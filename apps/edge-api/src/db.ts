import { Database } from 'bun:sqlite';
import { randomUUID } from 'node:crypto';

export type Db = Database;

export function openDatabase(path: string): Db {
  const db = new Database(path);
  db.run('PRAGMA journal_mode = WAL');
  db.run('PRAGMA foreign_keys = ON');
  db.run('PRAGMA busy_timeout = 5000');
  db.run('PRAGMA synchronous = NORMAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'USER',
      tier TEXT NOT NULL DEFAULT 'PENGANGGURAN',
      language TEXT NOT NULL DEFAULT 'id',
      balance_micro_idr INTEGER NOT NULL DEFAULT 0 CHECK (balance_micro_idr >= 0),
      promo_credit_micro_idr INTEGER NOT NULL DEFAULT 0 CHECK (promo_credit_micro_idr >= 0),
      overdraft_flagged INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      display_last4 TEXT NOT NULL,
      banned INTEGER NOT NULL DEFAULT 0,
      scope TEXT NOT NULL DEFAULT 'full',
      created_at TEXT NOT NULL,
      last_used_at TEXT,
      revoked_at TEXT
    );
    CREATE TABLE IF NOT EXISTS flows (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      alias TEXT NOT NULL UNIQUE,
      graph_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS flow_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      flow_id TEXT NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      graph_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_flow_versions_flow ON flow_versions(flow_id, id);
    CREATE TABLE IF NOT EXISTS topup_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      provider TEXT NOT NULL,
      provider_event_id TEXT,
      invoice_id TEXT,
      amount_idr INTEGER NOT NULL,
      net_credited_micro_idr INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      signature_hash TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(provider, provider_event_id),
      UNIQUE(provider, invoice_id)
    );
    CREATE TABLE IF NOT EXISTS wallet_holds (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id),
      amount_micro_idr INTEGER NOT NULL,
      promo_micro_idr INTEGER NOT NULL,
      cash_micro_idr INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'HELD',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS wallet_ledger (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      request_id TEXT NOT NULL,
      type TEXT NOT NULL,
      amount_micro_idr INTEGER NOT NULL,
      balance_after_micro_idr INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(request_id, type)
    );
    CREATE TABLE IF NOT EXISTS usage_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      key_id TEXT REFERENCES api_keys(id),
      request_id TEXT NOT NULL UNIQUE,
      model_id TEXT NOT NULL,
      route_alias TEXT,
      prompt_tokens INTEGER NOT NULL,
      completion_tokens INTEGER NOT NULL,
      billed_micro_idr INTEGER NOT NULL,
      cost_micro_idr INTEGER NOT NULL,
      fallback_attempts INTEGER NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS webhook_events (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      next_retry_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS model_routes (
      model_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      primary_route TEXT NOT NULL,
      fallback_routes_json TEXT NOT NULL DEFAULT '[]',
      retail_input_micro_idr_per_million INTEGER NOT NULL DEFAULT 0,
      retail_output_micro_idr_per_million INTEGER NOT NULL DEFAULT 0,
      cogs_input_micro_idr_per_million INTEGER NOT NULL DEFAULT 0,
      cogs_output_micro_idr_per_million INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS engine_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS engine_health (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      ok INTEGER NOT NULL,
      latency_ms INTEGER,
      status_code INTEGER,
      checked_at TEXT NOT NULL
    );
  `);
  migrate(db);

  /* Idempotent seed: populate model_routes if empty */
  db.prepare(`
    INSERT INTO model_routes (model_id, enabled, primary_route, fallback_routes_json, retail_input_micro_idr_per_million, retail_output_micro_idr_per_million, cogs_input_micro_idr_per_million, cogs_output_micro_idr_per_million)
    VALUES
      ('calo-tuyul', 1, 'google', '[]', 0, 0, 0, 0),
      ('calo-kilat', 1, 'nvidia', '[]', 0, 0, 0, 0),
      ('calo-santai', 1, 'elabs', '[]', 0, 0, 0, 0),
      ('calo-baperan', 1, 'freellmapi', '[]', 0, 0, 0, 0),
      ('calo-nembak', 1, 'ollama', '[]', 0, 0, 0, 0),
      ('calo-preman', 1, 'nvidia', '[]', 0, 0, 0, 0),
      ('calo-sakti', 1, 'google', '[]', 0, 0, 0, 0),
      ('calo-orang-dalem', 1, 'google', '[]', 0, 0, 0, 0),
      ('joki-naskah', 1, 'google', '[]', 0, 0, 0, 0),
      ('dukun-kode', 1, 'nvidia', '[]', 0, 0, 0, 0),
      ('adem-adab', 1, 'elabs', '[]', 0, 0, 0, 0),
      ('penipu-halu', 1, 'freellmapi', '[]', 0, 0, 0, 0)
    ON CONFLICT(model_id) DO NOTHING;
  `).run();
  return db;
}

/** Additive migrations for databases created before a column existed. */
function migrate(db: Db): void {
  const hasColumn = (table: string, column: string): boolean =>
    (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column);
  if (!hasColumn('api_keys', 'scope')) db.run("ALTER TABLE api_keys ADD COLUMN scope TEXT NOT NULL DEFAULT 'full'");
  if (!hasColumn('users', 'tenant_id')) db.run('ALTER TABLE users ADD COLUMN tenant_id TEXT');
  if (!hasColumn('users', 'identity_subject')) db.run('ALTER TABLE users ADD COLUMN identity_subject TEXT');
  db.run('CREATE INDEX IF NOT EXISTS idx_users_tenant ON users(tenant_id)');
  db.run('CREATE UNIQUE INDEX IF NOT EXISTS uq_users_identity_subject ON users(identity_subject) WHERE identity_subject IS NOT NULL');
  db.run("UPDATE model_routes SET primary_route = 'Qwen/' || SUBSTR(primary_route, 6) WHERE primary_route LIKE 'CALO/Qwen%'");
  db.run("UPDATE model_routes SET primary_route = 'llama3.2:1b' WHERE primary_route IN ('CALO3.2:1b', 'CALO/CALO3.2:1b')");
  // Repair the same legacy onSend redaction poison inside fallback arrays.
  // Only rows that actually contain a poisoned element are rewritten; every
  // other array (including valid custom admin fallbacks) is left byte-for-byte
  // intact. CASE ordering matters: 'CALO/CALO3.2:1b' must map to llama3.2:1b,
  // not be caught by the generic CALO/Qwen% prefix rule.
  db.run(`
    UPDATE model_routes
       SET fallback_routes_json = (
             SELECT json_group_array(
                      CASE
                        WHEN j.value IN ('CALO3.2:1b', 'CALO/CALO3.2:1b') THEN 'llama3.2:1b'
                        WHEN j.value LIKE 'CALO/Qwen%' THEN 'Qwen/' || SUBSTR(j.value, 6)
                        ELSE j.value
                      END
                    )
               FROM json_each(model_routes.fallback_routes_json) AS j
           )
     WHERE json_valid(fallback_routes_json)
       AND json_type(fallback_routes_json) = 'array'
       AND EXISTS (
             SELECT 1
               FROM json_each(model_routes.fallback_routes_json) AS p
              WHERE p.value LIKE 'CALO/Qwen%'
                 OR p.value IN ('CALO3.2:1b', 'CALO/CALO3.2:1b')
           )
  `);
}

export function newId(): string {
  return randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}
