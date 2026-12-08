#!/usr/bin/env node
// P02 — idempotent model_routes sync. Dry-run by default; --apply needs --backup-confirmed + reachable DB.

import { DatabaseSync } from 'node:sqlite';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const MODEL_IDS = [
  'calo-tuyul', 'calo-kilat', 'calo-santai', 'calo-baperan',
  'calo-nembak', 'calo-preman', 'calo-sakti', 'calo-orang-dalem',
  'joki-naskah', 'dukun-kode', 'adem-adab', 'penipu-halu',
];

const MAP = {
  'calo-tuyul': 'google', 'calo-kilat': 'nvidia', 'calo-santai': 'elabs',
  'calo-baperan': 'freellmapi', 'calo-nembak': 'ollama', 'calo-preman': 'nvidia',
  'calo-sakti': 'google', 'calo-orang-dalem': 'google', 'joki-naskah': 'google',
  'dukun-kode': 'nvidia', 'adem-adab': 'elabs', 'penipu-halu': 'freellmapi',
};

const argv = process.argv.slice(2);
const dryRun = !argv.includes('--apply');
const backupConfirmed = argv.includes('--backup-confirmed');
const dbArg = argv.find((a) => a.startsWith('--db='));
const dbPath = dbArg ? resolve(dbArg.slice(5)) : resolve('./calo-edge.db');

const dbExists = existsSync(dbPath);
let current = [];
let poisoned = [];

if (dbExists) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  current = db.prepare('SELECT model_id, primary_route, fallback_routes_json FROM model_routes').all();
  poisoned = current.filter((r) => String(r.primary_route || '').startsWith('CALO/') ||
    (() => { try { return (JSON.parse(r.fallback_routes_json || '[]') || []).some((v) => String(v).startsWith('CALO/')); } catch { return false; } })());
  db.close();
}

const before = new Map(current.map((r) => [r.model_id, r.primary_route]));
const plan = MODEL_IDS.map((id) => ({
  model_id: id,
  from: before.get(id) ?? '(absent)',
  to: MAP[id],
  changed: before.get(id) !== MAP[id],
}));

console.log('=== calo-model-routes-sync ===');
console.log(`mode: ${dryRun ? 'DRY-RUN' : 'APPLY'} | db: ${dbPath} | dbExists: ${dbExists}`);
console.log('12 intended mappings:');
for (const row of plan) console.log(`  ${row.model_id}: ${row.from} -> ${row.to}${row.changed ? ' [CHANGE]' : ''}`);
console.log(`before/after diff: ${plan.filter((r) => r.changed).length} change(s)`);

if (poisoned.length) {
  console.error(`FAIL: ${poisoned.length} remaining CALO/ prefixed route(s):`);
  for (const r of poisoned) console.error(`  ${r.model_id}: ${r.primary_route}`);
  process.exit(1);
}

if (dryRun) {
  console.log('DRY-RUN complete: no writes performed.');
  process.exit(0);
}

if (!backupConfirmed) {
  console.error('FAIL: --apply requires --backup-confirmed');
  process.exit(1);
}
if (!dbExists || !statSync(dbPath).isFile()) {
  console.error(`FAIL: --apply requires a reachable DB path: ${dbPath}`);
  process.exit(1);
}

const db = new DatabaseSync(dbPath);
const tx = db.transaction(() => {
  for (const row of plan) {
    db.prepare(`INSERT INTO model_routes (model_id, enabled, primary_route, fallback_routes_json, retail_input_micro_idr_per_million, retail_output_micro_idr_per_million, cogs_input_micro_idr_per_million, cogs_output_micro_idr_per_million)
      VALUES (?, 1, ?, '[]', 0, 0, 0, 0)
      ON CONFLICT(model_id) DO UPDATE SET primary_route = excluded.primary_route`).run(row.model_id, row.to);
  }
});
tx();
const after = db.prepare('SELECT model_id, primary_route FROM model_routes').all();
db.close();
if (after.some((r) => String(r.primary_route || '').startsWith('CALO/'))) {
  console.error('FAIL: CALO/ prefixed route remains after apply');
  process.exit(1);
}
console.log('APPLY complete: 12 mappings synced, 0 CALO/ routes remain.');
