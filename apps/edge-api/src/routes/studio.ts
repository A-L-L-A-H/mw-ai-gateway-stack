import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { ApiKeyCreateSchema, FlowCreateSchema, validateFlowGraph, type ModelId } from '@calo/core';
import type { AppConfig } from '../config.ts';
import type { Db } from '../db.ts';
import { newId, nowIso } from '../db.ts';
import { parsePagination } from '../pagination.ts';
import { fail, newApiKey, requireUser, HttpError } from '../security.ts';
import { resolveFlowModels, flowGuardPrompt, preauthorize, settle, refundHold } from '../wallet.ts';
import { isConfigured, callEngine, countTokens } from '../engine.ts';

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
    return db.prepare(`SELECT id, label, prefix, display_last4, scope, created_at, last_used_at, revoked_at, banned FROM api_keys WHERE user_id = ? ORDER BY created_at DESC`)
      .all(claims.sub);
  });

  app.post('/api/keys', { schema: { body: ApiKeyCreateSchema } }, async (request) => {
    const claims = await requireUser(request, db, config);
    const body = request.body as { label: string; scope?: string };
    const scope = body.scope === 'chat' || body.scope === 'billing' ? body.scope : 'full';
    const count = (db.prepare('SELECT COUNT(*) AS n FROM api_keys WHERE user_id = ? AND revoked_at IS NULL').get(claims.sub) as { n: number }).n;
    const limits: Record<string, number> = { PENGANGGURAN: 1, HUSTLER: 3, SULTAN: 10, SINDIKAT: 50 };
    const user = db.prepare('SELECT tier FROM users WHERE id = ?').get(claims.sub) as { tier: string };
    if (count >= (limits[user.tier] ?? 1)) fail(409, 'VALIDATION_ERROR', 'API key limit reached');
    const generated = newApiKey();
    const id = newId();
    db.prepare(`INSERT INTO api_keys (id, user_id, label, prefix, key_hash, display_last4, scope, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, claims.sub, body.label, generated.prefix, generated.hash, generated.last4, scope, nowIso());
    return { id, label: body.label, key: generated.raw, displayLast4: generated.last4, scope };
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
    db.prepare('INSERT INTO flow_versions (flow_id, name, graph_json, created_at) VALUES (?, ?, ?, ?)')
      .run(id, body.name, JSON.stringify(body.graph), nowIso());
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
    db.prepare('INSERT INTO flow_versions (flow_id, name, graph_json, created_at) VALUES (?, ?, ?, ?)')
      .run(id, body.name, JSON.stringify(body.graph), nowIso());
    return { ok: true };
  });

  app.delete('/api/flows/:id', async (request) => {
    const claims = await requireUser(request, db, config);
    const { id } = request.params as { id: string };
    db.prepare('DELETE FROM flows WHERE id = ? AND user_id = ?').run(id, claims.sub);
    return { ok: true };
  });

  app.get('/api/flows/:id/versions', async (request) => {
    const claims = await requireUser(request, db, config);
    const { id } = request.params as { id: string };
    const owned = db.prepare('SELECT 1 FROM flows WHERE id = ? AND user_id = ?').get(id, claims.sub);
    if (!owned) fail(404, 'FLOW_NOT_FOUND', 'Flow not found');
    return db.prepare('SELECT id, name, created_at FROM flow_versions WHERE flow_id = ? ORDER BY id DESC').all(id);
  });

  app.post('/api/flows/:id/versions/:versionId/rollback', async (request) => {
    const claims = await requireUser(request, db, config);
    const { id, versionId } = request.params as { id: string; versionId: string };
    const owned = db.prepare('SELECT 1 FROM flows WHERE id = ? AND user_id = ?').get(id, claims.sub);
    if (!owned) fail(404, 'FLOW_NOT_FOUND', 'Flow not found');
    const version = db.prepare('SELECT name, graph_json FROM flow_versions WHERE id = ? AND flow_id = ?')
      .get(Number(versionId), id) as { name: string; graph_json: string } | undefined;
    if (!version) fail(404, 'FLOW_NOT_FOUND', 'Version not found');
    db.prepare('UPDATE flows SET name = ?, graph_json = ?, updated_at = ? WHERE id = ?')
      .run(version.name, version.graph_json, nowIso(), id);
    // Snapshot the rollback target as a new version so history stays append-only.
    db.prepare('INSERT INTO flow_versions (flow_id, name, graph_json, created_at) VALUES (?, ?, ?, ?)')
      .run(id, version.name, version.graph_json, nowIso());
    return { ok: true, name: version.name };
  });

  app.post('/api/flows/current/test', async (request) => {
    await requireUser(request, db, config);
    const body = request.body as { graph: Parameters<typeof validateFlowGraph>[0]; prompt?: string };
    const result = validateFlowGraph(body.graph);
    if (!result.valid) throw Object.assign(new Error('Invalid flow graph'), { statusCode: 400, flowErrors: result.errors });
    // Build the chain from the unsaved graph: only model/fallback nodes with an enabled model ID.
    const disabledRows = db.prepare('SELECT model_id FROM model_routes WHERE enabled = 0').all() as { model_id: string }[];
    const disabled = new Set(disabledRows.map((r) => r.model_id));
    const chain = (body.graph.nodes as { type: string; config: { modelId?: string; timeoutMs?: number } }[])
      .filter((n) => (n.type === 'model' || n.type === 'fallback') && typeof n.config.modelId === 'string' && !disabled.has(n.config.modelId))
      .map((n) => ({ modelId: n.config.modelId as ModelId, timeoutMs: n.config.timeoutMs ?? 5_000 }));
    if (chain.length === 0) return { valid: true, alias: null };
    if (!isConfigured(db, config)) return { valid: true, alias: null, skipped: 'engine not configured' };
    const prompt = body.prompt ?? 'Test';
    const first = chain[0]!;
    const guard = (body.graph.nodes as { type: string; config: { prompt?: string } }[]).find((n) => n.type === 'guard' && n.config.prompt)?.config.prompt ?? null;
    const messages = guard ? [{ role: 'system' as const, content: guard }, { role: 'user' as const, content: prompt }] : [{ role: 'user' as const, content: prompt }];
    const estimatedPromptTokens = countTokens(messages.map((m) => m.content ?? '').join(''));
    const requestId = randomUUID();
    let holdMicroIdr: bigint;
    try {
      ({ holdMicroIdr } = preauthorize(db, 'temp-user', first.modelId, 'PENGANGGURAN', 128, requestId, estimatedPromptTokens));
    } catch {
      return { valid: true, alias: null, skipped: 'preauth failed' };
    }
    const controller = new AbortController();
    try {
      const res = await callEngine(db, config, { model: first.modelId, messages, stream: false }, first.modelId, chain, controller.signal);
      settle(db, {
        userId: 'temp-user', requestId, modelId: first.modelId,
        promptTokens: res.promptTokens, completionTokens: res.completionTokens,
        holdMicroIdr, fallbackAttempts: res.fallbackAttempts, latencyMs: 0,
      });
      return { valid: true, alias: null, output: res.content.slice(0, 200) };
    } catch (error) {
      refundHold(db, { userId: 'temp-user', requestId });
      if (error instanceof HttpError && error.envelope.error.code === 'UPSTREAM_UNAVAILABLE') {
        return { valid: true, alias: null, skipped: 'engine unavailable' };
      }
      throw error;
    }
  });

  app.post('/api/flows/:id/test', async (request) => {
    const claims = await requireUser(request, db, config);
    const { id } = request.params as { id: string };
    const row = db.prepare('SELECT alias, graph_json FROM flows WHERE id = ? AND user_id = ?').get(id, claims.sub) as
      { alias: string; graph_json: string } | undefined;
    if (!row) fail(404, 'FLOW_NOT_FOUND', 'Flow not found');
    const graph = JSON.parse(row.graph_json) as { nodes: unknown[]; edges: unknown[]; version: number; name: string };
    const validation = validateFlowGraph(graph as never);
    if (!validation.valid) return { valid: false, alias: row.alias, errors: validation.errors };
    if (!isConfigured(db, config)) return { valid: true, alias: row.alias, skipped: 'engine not configured' };
    const body = request.body as { prompt?: string };
    const prompt = body.prompt ?? 'Test';
    let chain: { modelId: ModelId; timeoutMs: number }[];
    try {
      chain = resolveFlowModels(db, row.alias, claims.sub);
    } catch {
      return { valid: true, alias: row.alias, skipped: 'no models in flow' };
    }
    const first = chain[0];
    if (!first) return { valid: true, alias: row.alias, skipped: 'no models in flow' };
    const guard = flowGuardPrompt(db, row.alias, claims.sub);
    const messages = guard ? [{ role: 'system' as const, content: guard }, { role: 'user' as const, content: prompt }] : [{ role: 'user' as const, content: prompt }];
    const estimatedPromptTokens = countTokens(messages.map((m) => m.content ?? '').join(''));
    const requestId = randomUUID();
    let holdMicroIdr: bigint;
    try {
      ({ holdMicroIdr } = preauthorize(db, claims.sub, first.modelId, 'PENGANGGURAN', 128, requestId, estimatedPromptTokens));
    } catch (error) {
      return { valid: true, alias: row.alias, skipped: 'preauth failed' };
    }
    const controller = new AbortController();
    try {
      const res = await callEngine(db, config, { model: first.modelId, messages, stream: false }, first.modelId, chain, controller.signal);
      settle(db, {
        userId: claims.sub, requestId, modelId: first.modelId,
        promptTokens: res.promptTokens, completionTokens: res.completionTokens,
        holdMicroIdr, fallbackAttempts: res.fallbackAttempts, latencyMs: 0,
        routeAlias: row.alias,
      });
      return { valid: true, alias: row.alias, output: res.content.slice(0, 200) };
    } catch (error) {
      refundHold(db, { userId: claims.sub, requestId });
      if (error instanceof HttpError && error.envelope.error.code === 'UPSTREAM_UNAVAILABLE') {
        return { valid: true, alias: row.alias, skipped: 'engine unavailable' };
      }
      throw error;
    }
  });

  app.get('/api/usage', async (request) => {
    const claims = await requireUser(request, db, config);
    const { limit, offset } = parsePagination(request.query);
    const rows = db.prepare(`SELECT request_id, model_id, route_alias, prompt_tokens, completion_tokens, billed_micro_idr, fallback_attempts, latency_ms, created_at
      FROM usage_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(claims.sub, limit, offset);
    return { items: rows, limit, offset };
  });
}
