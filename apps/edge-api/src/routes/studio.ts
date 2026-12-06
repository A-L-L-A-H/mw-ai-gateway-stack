import type { FastifyInstance } from 'fastify';
import { ApiKeyCreateSchema, FlowCreateSchema, validateFlowGraph } from '@calo/core';
import type { AppConfig } from '../config.ts';
import type { Db } from '../db.ts';
import { newId, nowIso } from '../db.ts';
import { parsePagination } from '../pagination.ts';
import { fail, newApiKey, requireUser } from '../security.ts';

export function registerStudioRoutes(app: FastifyInstance, db: Db, config: AppConfig): void {
  app.get('/api/console/summary', async (request) => {
    const claims = await requireUser(request, db, config);
    const user = db.prepare('SELECT balance_micro_idr, promo_credit_micro_idr, tier FROM users WHERE id = ?')
      .get(claims.sub) as { balance_micro_idr: number; promo_credit_micro_idr: number; tier: string } | undefined;
    const usage = db.prepare(`SELECT COALESCE(SUM(prompt_tokens + completion_tokens), 0) AS tokens,
        COALESCE(SUM(billed_micro_idr), 0) AS costMicroIdr, COUNT(*) AS requests
      FROM usage_logs WHERE user_id = ?`)
      .get(claims.sub) as { tokens: number; costMicroIdr: number; requests: number };
    return {
      balanceMicroIdr: String(user?.balance_micro_idr ?? 0),
      promoMicroIdr: String(user?.promo_credit_micro_idr ?? 0),
      tier: user?.tier ?? 'PENGANGGURAN',
      usage: { tokens: usage.tokens, costMicroIdr: String(usage.costMicroIdr), requests: usage.requests },
    };
  });

  app.get('/api/keys', async (request) => {
    const claims = await requireUser(request, db, config);
    return db.prepare(`SELECT id, label, prefix, display_last4, created_at, last_used_at, revoked_at, banned FROM api_keys WHERE user_id = ? ORDER BY created_at DESC`)
      .all(claims.sub);
  });

  app.post('/api/keys', { schema: { body: ApiKeyCreateSchema } }, async (request) => {
    const claims = await requireUser(request, db, config);
    const body = request.body as { label: string };
    const count = (db.prepare('SELECT COUNT(*) AS n FROM api_keys WHERE user_id = ? AND revoked_at IS NULL').get(claims.sub) as { n: number }).n;
    const limits: Record<string, number> = { PENGANGGURAN: 1, HUSTLER: 3, SULTAN: 10, SINDIKAT: 50 };
    const user = db.prepare('SELECT tier FROM users WHERE id = ?').get(claims.sub) as { tier: string };
    if (count >= (limits[user.tier] ?? 1)) fail(409, 'VALIDATION_ERROR', 'API key limit reached');
    const generated = newApiKey();
    const id = newId();
    db.prepare(`INSERT INTO api_keys (id, user_id, label, prefix, key_hash, display_last4, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(id, claims.sub, body.label, generated.prefix, generated.hash, generated.last4, nowIso());
    return { id, label: body.label, key: generated.raw, displayLast4: generated.last4 };
  });

  app.delete('/api/keys/:id', async (request) => {
    const claims = await requireUser(request, db, config);
    const { id } = request.params as { id: string };
    const result = db.prepare('UPDATE api_keys SET revoked_at = ? WHERE id = ? AND user_id = ?').run(nowIso(), id, claims.sub);
    if (result.changes === 0) fail(404, 'VALIDATION_ERROR', 'Key not found');
    return { ok: true };
  });

  app.get('/api/flows', async (request) => {
    const claims = await requireUser(request, db, config);
    return db.prepare(`SELECT id, name, alias, updated_at, graph_json FROM flows WHERE user_id = ? ORDER BY updated_at DESC`)
      .all(claims.sub).map((row) => {
        const flow = row as { id: string; name: string; alias: string; updated_at: string; graph_json: string };
        const graph = JSON.parse(flow.graph_json) as { nodes: unknown[] };
        return { id: flow.id, name: flow.name, alias: flow.alias, updatedAt: flow.updated_at, nodeCount: graph.nodes.length };
      });
  });

  app.post('/api/flows', { schema: { body: FlowCreateSchema } }, async (request) => {
    const claims = await requireUser(request, db, config);
    const body = request.body as { name: string; graph: { version: number; nodes: unknown[]; edges: unknown[]; name: string } };
    const result = validateFlowGraph(body.graph as never);
    if (!result.valid) throw Object.assign(new Error('Invalid flow graph'), { statusCode: 400, flowErrors: result.errors });
    const id = newId();
    const alias = `flow-${id.slice(0, 8)}`;
    db.prepare('INSERT INTO flows (id, user_id, name, alias, graph_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, claims.sub, body.name, alias, JSON.stringify(body.graph), nowIso());
    return { id, name: body.name, alias, nodeCount: body.graph.nodes.length, updatedAt: nowIso() };
  });

  app.put('/api/flows/:id', async (request) => {
    const claims = await requireUser(request, db, config);
    const { id } = request.params as { id: string };
    const body = request.body as { name: string; graph: { version: number; nodes: unknown[]; edges: unknown[]; name: string } };
    const result = validateFlowGraph(body.graph as never);
    if (!result.valid) throw Object.assign(new Error('Invalid flow graph'), { statusCode: 400, flowErrors: result.errors });
    const updated = db.prepare('UPDATE flows SET name = ?, graph_json = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(body.name, JSON.stringify(body.graph), nowIso(), id, claims.sub);
    if (updated.changes === 0) fail(404, 'FLOW_NOT_FOUND', 'Flow not found');
    return { ok: true };
  });

  app.delete('/api/flows/:id', async (request) => {
    const claims = await requireUser(request, db, config);
    const { id } = request.params as { id: string };
    db.prepare('DELETE FROM flows WHERE id = ? AND user_id = ?').run(id, claims.sub);
    return { ok: true };
  });

  app.post('/api/flows/current/test', async (request) => {
    await requireUser(request, db, config);
    const body = request.body as { graph: Parameters<typeof validateFlowGraph>[0] };
    const result = validateFlowGraph(body.graph);
    if (!result.valid) throw Object.assign(new Error('Invalid flow graph'), { statusCode: 400, flowErrors: result.errors });
    return { valid: true, alias: null };
  });

  app.post('/api/flows/:id/test', async (request) => {
    const claims = await requireUser(request, db, config);
    const { id } = request.params as { id: string };
    const row = db.prepare('SELECT alias, graph_json FROM flows WHERE id = ? AND user_id = ?').get(id, claims.sub) as
      { alias: string; graph_json: string } | undefined;
    if (!row) fail(404, 'FLOW_NOT_FOUND', 'Flow not found');
    const graph = JSON.parse(row.graph_json) as { nodes: unknown[]; edges: unknown[]; version: number; name: string };
    return { valid: validateFlowGraph(graph as never).valid, alias: row.alias };
  });

  app.get('/api/usage', async (request) => {
    const claims = await requireUser(request, db, config);
    const { limit, offset } = parsePagination(request.query);
    const rows = db.prepare(`SELECT request_id, model_id, route_alias, prompt_tokens, completion_tokens, billed_micro_idr, fallback_attempts, latency_ms, created_at
      FROM usage_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(claims.sub, limit, offset);
    return { items: rows, limit, offset };
  });
}
