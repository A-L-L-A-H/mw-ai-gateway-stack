import { describe, expect, test } from 'bun:test';
import { unlinkSync } from 'node:fs';
import { MODEL_IDS } from '@calo/core';
import { openDatabase } from '../db.ts';

function tempDbPath(): string {
  return `./.test-db-routes-${Math.random().toString(36).slice(2)}.db`;
}

function cleanupDb(path: string): void {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      unlinkSync(`${path}${suffix}`);
    } catch {
      /* ignore missing temp files */
    }
  }
}

describe('openDatabase model_routes seed & targeted corruption repair (G05)', () => {
  test('fresh DB seeds all 12 MODEL_IDS with ON CONFLICT DO NOTHING and sets busy_timeout=5000', () => {
    const db = openDatabase(':memory:');
    try {
      const timeoutRow = db.prepare('PRAGMA busy_timeout').get() as { timeout: number };
      expect(timeoutRow.timeout).toBe(5000);

      const rows = db
        .prepare('SELECT model_id, enabled, primary_route, fallback_routes_json FROM model_routes ORDER BY model_id')
        .all() as Array<{
        model_id: string;
        enabled: number;
        primary_route: string;
        fallback_routes_json: string;
      }>;

      expect(rows).toHaveLength(12);
      expect(rows.map((r) => r.model_id).sort()).toEqual([...MODEL_IDS].sort());
      for (const row of rows) {
        expect(row.enabled).toBe(1);
        expect(row.primary_route.length).toBeGreaterThan(0);
        expect(row.fallback_routes_json).toBe('[]');
      }
    } finally {
      db.close();
    }
  });

  test('heals corrupted CALO/Qwen% and CALO3.2:1b / CALO/CALO3.2:1b rows across reopen while preserving valid custom admin routes', () => {
    const path = tempDbPath();
    try {
      const db1 = openDatabase(path);
      // Inject corrupted rows and valid custom admin edits
      db1.prepare("UPDATE model_routes SET primary_route = 'CALO/Qwen3.8-Flash-Next' WHERE model_id = 'calo-tuyul'").run();
      db1.prepare("UPDATE model_routes SET primary_route = 'CALO/Qwen2.5-Coder-32B-Instruct' WHERE model_id = 'dukun-kode'").run();
      db1.prepare("UPDATE model_routes SET primary_route = 'CALO3.2:1b' WHERE model_id = 'calo-nembak'").run();
      db1.prepare("UPDATE model_routes SET primary_route = 'CALO/CALO3.2:1b' WHERE model_id = 'calo-baperan'").run();

      // Valid custom admin edits that MUST NOT be overwritten by migrate() or ON CONFLICT DO NOTHING seed
      db1
        .prepare(
          `UPDATE model_routes
             SET enabled = 0,
                 primary_route = 'custom-provider/my-model-v2',
                 fallback_routes_json = '["backup-1","backup-2"]',
                 retail_input_micro_idr_per_million = 12345,
                 retail_output_micro_idr_per_million = 67890
           WHERE model_id = 'calo-sakti'`,
        )
        .run();
      db1.prepare("UPDATE model_routes SET primary_route = 'Qwen/Qwen3-235B-A22B' WHERE model_id = 'calo-orang-dalem'").run();
      db1.prepare("UPDATE model_routes SET primary_route = 'llama3.2:1b' WHERE model_id = 'calo-santai'").run();

      // Poisoned fallback arrays from the legacy onSend redaction must be repaired too.
      db1
        .prepare("UPDATE model_routes SET fallback_routes_json = ? WHERE model_id = ?")
        .run('["CALO/Qwen2.5-Coder-32B-Instruct","CALO/CALO3.2:1b"]', 'calo-tuyul');
      db1
        .prepare("UPDATE model_routes SET fallback_routes_json = ? WHERE model_id = ?")
        .run('["backup-1","backup-2"]', 'calo-nembak');
      db1.close();

      // Reopen database -> triggers migrate(db) and ON CONFLICT(model_id) DO NOTHING seed
      const db2 = openDatabase(path);
      const byId = new Map(
        (
          db2
            .prepare(
              `SELECT model_id, enabled, primary_route, fallback_routes_json,
                      retail_input_micro_idr_per_million, retail_output_micro_idr_per_million
                 FROM model_routes`,
            )
            .all() as Array<{
            model_id: string;
            enabled: number;
            primary_route: string;
            fallback_routes_json: string;
            retail_input_micro_idr_per_million: number;
            retail_output_micro_idr_per_million: number;
          }>
        ).map((r) => [r.model_id, r]),
      );

      expect(byId.size).toBe(12);

      // Corrupted rows healed cleanly (no double prefix, exact restoration)
      expect(byId.get('calo-tuyul')?.primary_route).toBe('Qwen/Qwen3.8-Flash-Next');
      expect(byId.get('dukun-kode')?.primary_route).toBe('Qwen/Qwen2.5-Coder-32B-Instruct');
      expect(byId.get('calo-nembak')?.primary_route).toBe('llama3.2:1b');
      expect(byId.get('calo-baperan')?.primary_route).toBe('llama3.2:1b');
      expect(byId.get('calo-tuyul')?.fallback_routes_json).toBe('["Qwen/Qwen2.5-Coder-32B-Instruct","llama3.2:1b"]');
      expect(byId.get('calo-nembak')?.fallback_routes_json).toBe('["backup-1","backup-2"]');

      // Custom admin routes & pricing preserved intact
      const sakti = byId.get('calo-sakti');
      expect(sakti?.enabled).toBe(0);
      expect(sakti?.primary_route).toBe('custom-provider/my-model-v2');
      expect(sakti?.fallback_routes_json).toBe('["backup-1","backup-2"]');
      expect(sakti?.retail_input_micro_idr_per_million).toBe(12345);
      expect(sakti?.retail_output_micro_idr_per_million).toBe(67890);

      expect(byId.get('calo-orang-dalem')?.primary_route).toBe('Qwen/Qwen3-235B-A22B');
      expect(byId.get('calo-santai')?.primary_route).toBe('llama3.2:1b');
      expect(byId.get('calo-kilat')?.primary_route).toBe('nvidia');

      db2.close();

      // Reopen a second time to verify idempotency
      const db3 = openDatabase(path);
      const tuyulAgain = db3.prepare("SELECT primary_route, fallback_routes_json FROM model_routes WHERE model_id = 'calo-tuyul'").get() as {
        primary_route: string;
        fallback_routes_json: string;
      };
      const nembakAgain = db3.prepare("SELECT primary_route FROM model_routes WHERE model_id = 'calo-nembak'").get() as {
        primary_route: string;
      };
      const saktiAgain = db3.prepare("SELECT primary_route, enabled FROM model_routes WHERE model_id = 'calo-sakti'").get() as {
        primary_route: string;
        enabled: number;
      };
      expect(tuyulAgain.primary_route).toBe('Qwen/Qwen3.8-Flash-Next');
      expect(tuyulAgain.fallback_routes_json).toBe('["Qwen/Qwen2.5-Coder-32B-Instruct","llama3.2:1b"]');
      expect(nembakAgain.primary_route).toBe('llama3.2:1b');
      expect(saktiAgain.primary_route).toBe('custom-provider/my-model-v2');
      expect(saktiAgain.enabled).toBe(0);
      db3.close();
    } finally {
      cleanupDb(path);
    }
  });
});
