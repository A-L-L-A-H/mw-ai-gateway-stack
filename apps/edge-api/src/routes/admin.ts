import type { FastifyInstance } from 'fastify';
import { createHmac } from 'node:crypto';
import { AdminEngineConfigUpdateSchema, AdminModelRouteUpdateSchema, CALO_MODELS, MODEL_IDS, isModelId, TIER_CONFIG, type TierId } from '@calo/core';
import type { AppConfig } from '../config.ts';
import type { Db } from '../db.ts';
import { nowIso } from '../db.ts';
import { fail, requireAdmin, requireUser } from '../security.ts';
import { creditPromoWallet } from '../wallet.ts';
import { checkEngine, lastEngineStatus, engineConfig } from '../engine.ts';
import { parsePagination } from '../pagination.ts';

export const MAX_WEBHOOK_RETRIES = 5;
const RETRY_BASE_DELAY_MS = 60_000; // 1 minute base, exponential backoff

export function scheduleNextRetry(attempts: number): string {
  const delayMs = RETRY_BASE_DELAY_MS * Math.pow(2, attempts - 1);
  return new Date(Date.now() + delayMs).toISOString();
}

export function registerAdminRoutes(app: FastifyInstance, db: Db, config: AppConfig): void {
  app.get('/api/admin/models', async (request) => {
    requireAdmin(await requireUser(request, db, config));
    return MODEL_IDS.map((id) => {
      const model = CALO_MODELS[id];
      const row = db.prepare('SELECT enabled, primary_route, fallback_routes_json, retail_input_micro_idr_per_million, retail_output_micro_idr_per_million, cogs_input_micro_idr_per_million, cogs_output_micro_idr_per_million FROM model_routes WHERE model_id = ?')
        .get(id) as { enabled: number; primary_route: string; fallback_routes_json: string; retail_input_micro_idr_per_million: number; retail_output_micro_idr_per_million: number; cogs_input_micro_idr_per_million: number; cogs_output_micro_idr_per_million: number } | undefined;
      return {
        modelId: id,
        titleId: model.titleId,
        enabled: row?.enabled !== 0,
        primaryRoute: row?.primary_route ?? '',
        fallbackRoutes: JSON.parse(row?.fallback_routes_json ?? '[]') as string[],
        retailInputMicroIdrPerMillion: String(row?.retail_input_micro_idr_per_million ?? Number(model.retailInputMicroIdrPerMillion)),
        retailOutputMicroIdrPerMillion: String(row?.retail_output_micro_idr_per_million ?? Number(model.retailOutputMicroIdrPerMillion)),
        cogsInputMicroIdrPerMillion: String(row?.cogs_input_micro_idr_per_million ?? Number(model.cogsInputMicroIdrPerMillion)),
        cogsOutputMicroIdrPerMillion: String(row?.cogs_output_micro_idr_per_million ?? Number(model.cogsOutputMicroIdrPerMillion)),
      };
    });
  });

  app.put('/api/admin/models', { schema: { body: AdminModelRouteUpdateSchema } }, async (request) => {
    requireAdmin(await requireUser(request, db, config));
    const body = request.body as {
      modelId: string; enabled: boolean; primaryRoute: string; fallbackRoutes: string[];
      retailInputMicroIdrPerMillion: string; retailOutputMicroIdrPerMillion: string;
      cogsInputMicroIdrPerMillion: string; cogsOutputMicroIdrPerMillion: string;
    };
    if (!isModelId(body.modelId)) fail(400, 'VALIDATION_ERROR', 'Unknown model');
    db.prepare(`INSERT INTO model_routes (model_id, enabled, primary_route, fallback_routes_json, retail_input_micro_idr_per_million, retail_output_micro_idr_per_million, cogs_input_micro_idr_per_million, cogs_output_micro_idr_per_million)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(model_id) DO UPDATE SET enabled = excluded.enabled, primary_route = excluded.primary_route,
        fallback_routes_json = excluded.fallback_routes_json, retail_input_micro_idr_per_million = excluded.retail_input_micro_idr_per_million,
        retail_output_micro_idr_per_million = excluded.retail_output_micro_idr_per_million,
        cogs_input_micro_idr_per_million = excluded.cogs_input_micro_idr_per_million,
        cogs_output_micro_idr_per_million = excluded.cogs_output_micro_idr_per_million`)
      .run(body.modelId, body.enabled ? 1 : 0, body.primaryRoute, JSON.stringify(body.fallbackRoutes),
        Number(body.retailInputMicroIdrPerMillion), Number(body.retailOutputMicroIdrPerMillion),
        Number(body.cogsInputMicroIdrPerMillion), Number(body.cogsOutputMicroIdrPerMillion));
    return { ok: true };
  });

  app.get('/api/admin/engine/status', async (request) => {
    requireAdmin(await requireUser(request, db, config));
    return lastEngineStatus(db);
  });

  app.put('/api/admin/engine/config', { schema: { body: AdminEngineConfigUpdateSchema } }, async (request) => {
    requireAdmin(await requireUser(request, db, config));
    const body = request.body as { engineBaseUrl: string; timeoutMs: number; maxRetries: number };
    db.prepare('INSERT OR REPLACE INTO engine_config (id, value, updated_at) VALUES (1, ?, ?)')
      .run(JSON.stringify({ engineBaseUrl: body.engineBaseUrl, timeoutMs: body.timeoutMs, maxRetries: body.maxRetries }), nowIso());
    return { ok: true };
  });

  app.post('/api/admin/engine/test', async (request) => {
    requireAdmin(await requireUser(request, db, config));
    const result = await checkEngine(db, config);
    return { ok: result.ok, latencyMs: result.latencyMs, statusCode: result.statusCode, checkedAt: result.checkedAt };
  });

  app.get('/api/admin/margin', async (request) => {
    requireAdmin(await requireUser(request, db, config));
    const { days } = request.query as { days?: string };
    const windowDays = days === '7' || days === '30' || days === '90' ? Number(days) : 30;
    const since = new Date(Date.now() - windowDays * 86_400_000).toISOString();
    const revenue = db.prepare('SELECT COALESCE(SUM(billed_micro_idr), 0) AS total FROM usage_logs WHERE created_at >= ?').get(since) as { total: number };
    const cogs = db.prepare('SELECT COALESCE(SUM(cost_micro_idr), 0) AS total FROM usage_logs WHERE created_at >= ?').get(since) as { total: number };
    const escrow = db.prepare('SELECT COALESCE(SUM(balance_micro_idr), 0) AS total FROM users').get() as { total: number };
    const daily = db.prepare(`SELECT substr(created_at, 1, 10) AS day,
        COALESCE(SUM(billed_micro_idr), 0) AS revenue, COALESCE(SUM(cost_micro_idr), 0) AS cost
      FROM usage_logs WHERE created_at >= ? GROUP BY day ORDER BY day`)
      .all(since) as { day: string; revenue: number; cost: number }[];
    const models = MODEL_IDS.map((id) => {
      const row = db.prepare('SELECT COALESCE(SUM(billed_micro_idr), 0) AS revenue, COALESCE(SUM(cost_micro_idr), 0) AS cost FROM usage_logs WHERE model_id = ? AND created_at >= ?')
        .get(id, since) as { revenue: number; cost: number };
      const percent = row.revenue === 0 ? 0 : Number((((BigInt(row.revenue) - BigInt(row.cost)) * 10000n) / BigInt(row.revenue)).toString()) / 100;
      return { modelId: id, revenueMicroIdr: String(row.revenue), cogsMicroIdr: String(row.cost), marginPercent: percent };
    });
    return {
      generatedAt: nowIso(),
      totalEscrowMicroIdr: String(escrow.total),
      grossRevenueMicroIdr: String(revenue.total),
      upstreamCostMicroIdr: String(cogs.total),
      models,
      daily: daily.map((point) => ({ day: `${point.day}T00:00:00.000Z`, revenueMicroIdr: String(point.revenue), cogsMicroIdr: String(point.cost) })),
    };
  });

  // Manual trigger for monthly subscription credit (cron target). Grants promo credit per tier.
  app.post('/api/admin/cron/monthly-credit', async (request) => {
    requireAdmin(await requireUser(request, db, config));
    const users = db.prepare('SELECT id, tier FROM users WHERE tier IN (?, ?)').all('SULTAN', 'SINDIKAT') as { id: string; tier: TierId }[];
    let granted = 0;
    for (const u of users) {
      const amount = TIER_CONFIG[u.tier]?.monthlyCreditMicroIdr ?? 0;
      if (amount > 0) {
        creditPromoWallet(db, u.id, BigInt(amount), `subscription:monthly:${u.tier}:${u.id}`);
        granted += 1;
      }
    }
    return { ok: true, granted, timestamp: nowIso() };
  });

  // Webhook retry cron: process pending webhook_events up to MAX_WEBHOOK_RETRIES
  app.post('/api/admin/cron/webhook-retry', async (request) => {
    requireAdmin(await requireUser(request, db, config));
    const now = nowIso();
    const pending = db.prepare(`SELECT id, provider, payload_json, attempts FROM webhook_events
      WHERE status = 'PENDING' AND attempts < ? AND next_retry_at <= ?`)
      .all(MAX_WEBHOOK_RETRIES, now) as { id: string; provider: string; payload_json: string; attempts: number }[];

    let processed = 0;
    let succeeded = 0;
    let deadLettered = 0;

    for (const evt of pending) {
      processed += 1;
      const payload = JSON.parse(evt.payload_json);
      try {
        // Re-dispatch to the appropriate webhook handler
        if (evt.provider === 'midtrans') {
          const response = await fetch(`${config.publicBaseUrl}/api/billing/webhook/midtrans`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          if (response.ok) {
            db.prepare("UPDATE webhook_events SET status = 'COMPLETED' WHERE id = ?").run(evt.id);
            succeeded += 1;
            continue;
          }
        } else {
          // Internal/sandbox webhook
          if (!config.webhookSecret) {
            throw new Error('Webhook secret not configured');
          }
          const response = await fetch(`${config.publicBaseUrl}/api/billing/webhook/${evt.provider}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Webhook-Signature': createHmac('sha256', config.webhookSecret).update(JSON.stringify(payload)).digest('hex'),
            },
            body: JSON.stringify(payload),
          });
          if (response.ok) {
            db.prepare("UPDATE webhook_events SET status = 'COMPLETED' WHERE id = ?").run(evt.id);
            succeeded += 1;
            continue;
          }
        }
      } catch {
        // Network error, will retry
      }

      const nextAttempts = evt.attempts + 1;
      if (nextAttempts >= MAX_WEBHOOK_RETRIES) {
        db.prepare("UPDATE webhook_events SET status = 'DEAD_LETTER', last_error = ?, attempts = ? WHERE id = ?")
          .run('Max retries exceeded', nextAttempts, evt.id);
        deadLettered += 1;
      } else {
        db.prepare("UPDATE webhook_events SET attempts = ?, last_error = ?, next_retry_at = ? WHERE id = ?")
          .run(nextAttempts, 'Retry failed', scheduleNextRetry(nextAttempts), evt.id);
      }
    }

    return { ok: true, processed, succeeded, deadLettered, timestamp: nowIso() };
  });

  // Admin endpoint to view webhook dead-letter queue
  app.get('/api/admin/webhooks/dead-letter', async (request) => {
    requireAdmin(await requireUser(request, db, config));
    const { limit, offset } = parsePagination(request.query);
    const items = db.prepare(`SELECT id, provider, payload_json, attempts, last_error, created_at FROM webhook_events
      WHERE status = 'DEAD_LETTER' ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .all(limit, offset);
    const total = db.prepare("SELECT COUNT(*) AS count FROM webhook_events WHERE status = 'DEAD_LETTER'").get() as { count: number };
    return { items, limit, offset, total: total.count };
  });

  // Admin endpoint to manually retry a dead-letter webhook
  app.post('/api/admin/webhooks/dead-letter/:id/retry', async (request) => {
    requireAdmin(await requireUser(request, db, config));
    const { id } = request.params as { id: string };
    const evt = db.prepare("SELECT * FROM webhook_events WHERE id = ? AND status = 'DEAD_LETTER'").get(id) as
      { id: string; provider: string; payload_json: string } | undefined;
    if (!evt) fail(404, 'BILLING_INVOICE_NOT_FOUND', 'Dead-letter entry not found');

    db.prepare("UPDATE webhook_events SET status = 'PENDING', attempts = 0, last_error = NULL, next_retry_at = ? WHERE id = ?")
      .run(scheduleNextRetry(0), id);

    return { ok: true, message: 'Re-queued for retry' };
  });

  // Engine health monitoring cron: checks engine and records status, triggers alert if unhealthy
  app.post('/api/admin/cron/engine-health', async (request) => {
    requireAdmin(await requireUser(request, db, config));
    const result = await checkEngine(db, config);
    let alerted = false;
    if (!result.ok && config.engineHealthWebhookUrl) {
      try {
        await fetch(config.engineHealthWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            alert: 'engine_unhealthy',
            engineBaseUrl: engineConfig(db, config).engineBaseUrl,
            latencyMs: result.latencyMs,
            statusCode: result.statusCode,
            checkedAt: result.checkedAt,
          }),
        });
        alerted = true;
      } catch {
        // Silently fail alert delivery
      }
    }
    return { alerted, ...result };
  });

  // Admin endpoint to configure alert webhook
  app.put('/api/admin/engine/alert-config', async (request) => {
    requireAdmin(await requireUser(request, db, config));
    const body = request.body as { webhookUrl?: string };
    // Store in a simple key-value config table or env
    // For now just return the config; real implementation would persist
    return { ok: true, webhookUrl: body.webhookUrl ?? config.engineHealthWebhookUrl };
  });
}