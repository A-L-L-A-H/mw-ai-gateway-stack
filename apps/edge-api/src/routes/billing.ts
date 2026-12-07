import type { FastifyInstance, FastifyPluginCallback } from 'fastify';
import { randomUUID } from 'node:crypto';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { TopupRequestSchema, calculateTopupBreakdown, idrToMicro } from '@calo/core';
import type { AppConfig } from '../config.ts';
import type { Db } from '../db.ts';
import { newId, nowIso } from '../db.ts';
import { parsePagination } from '../pagination.ts';
import { assertSafeMicro } from '../wallet.ts';
import { HttpError, envelope, fail, requireUser, sha256 } from '../security.ts';
import { creditWallet } from '../wallet.ts';
import { createMidtransSnapToken, verifyMidtransSignature, isSuccessfulPayment, isFailedPayment, type MidtransChargeResponse } from '../routes/midtrans.ts';
import { scheduleNextRetry } from '../routes/admin.ts';
import { createMwPayClient } from '../lib/mw-pay.ts';

export async function registerBillingRoutes(app: FastifyInstance, db: Db, config: AppConfig): Promise<void> {
  app.post('/api/billing/topup', { schema: { body: TopupRequestSchema } }, async (request) => {
    const claims = await requireUser(request, db, config);
    const body = request.body as { amountIdr: number; method: 'qris' | 'dana' | 'ovo' | 'gopay' | 'shopeepay' | 'va' };
    let breakdown;
    try {
      breakdown = calculateTopupBreakdown(body.amountIdr, body.method);
    } catch {
      fail(400, 'BILLING_INVALID_AMOUNT', 'Invalid top-up amount or method');
    }
    const id = newId();
    assertSafeMicro(idrToMicro(breakdown.netCreditedIdr));
    // Default provider is 'internal' (manual/sandbox); becomes 'midtrans' only if Snap succeeds
    db.prepare(`INSERT INTO topup_events (id, user_id, provider, invoice_id, amount_idr, net_credited_micro_idr, status, created_at)
      VALUES (?, ?, 'internal', ?, ?, ?, 'PENDING', ?)`)
      .run(id, claims.sub, `inv_${id}`, breakdown.amountIdr, Number(idrToMicro(breakdown.netCreditedIdr)), nowIso());

    let checkoutUrl: string | undefined;
    if (config.midtransServerKey) {
      try {
        const user = db.prepare('SELECT email FROM users WHERE id = ?').get(claims.sub) as { email: string } | undefined;
        const snap = await createMidtransSnapToken(config, {
          orderId: id,
          amountIdr: breakdown.amountIdr,
          customerEmail: user?.email ?? 'user@calo.local',
        });
        checkoutUrl = snap.redirect_url;
        db.prepare('UPDATE topup_events SET provider = ? WHERE id = ?').run('midtrans', id);
      } catch (error) {
        // Log error but don't fail - invoice still created with internal provider
        console.error('Midtrans token creation failed:', error);
      }
    }

    return {
      invoiceId: id,
      status: 'PENDING',
      amountIdr: breakdown.amountIdr,
      netCreditedIdr: breakdown.netCreditedIdr,
      feePassedToCustomerIdr: breakdown.feePassedToCustomerIdr,
      checkoutUrl,
    };
  });

  app.get('/api/billing/invoices/:id', async (request) => {
    const claims = await requireUser(request, db, config);
    const { id } = request.params as { id: string };
    const invoice = db.prepare('SELECT id, status, amount_idr, net_credited_micro_idr, created_at FROM topup_events WHERE id = ? AND user_id = ?')
      .get(id, claims.sub);
    if (!invoice) fail(404, 'BILLING_INVOICE_NOT_FOUND', 'Invoice not found');
    return invoice;
  });

  app.get('/api/billing/ledger', async (request) => {
    const claims = await requireUser(request, db, config);
    const user = db.prepare('SELECT balance_micro_idr, promo_credit_micro_idr, overdraft_flagged FROM users WHERE id = ?')
      .get(claims.sub) as { balance_micro_idr: number; promo_credit_micro_idr: number; overdraft_flagged: number };
    const { limit, offset } = parsePagination(request.query);
    const entries = db.prepare(`SELECT type, amount_micro_idr, balance_after_micro_idr, created_at FROM wallet_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .all(claims.sub, limit, offset);
    return { ...user, entries, limit, offset };
  });

  // Encapsulated plugin keeps the raw-Buffer parser scoped to webhook routes.
  const webhookPlugin: FastifyPluginCallback = (instance, _opts, done) => {
    instance.post('/api/billing/webhook/:provider', { config: { rawWebhookBody: true } as never }, async (request) => {
      if (!config.webhookSecret) {
        throw new HttpError(503, envelope('BILLING_WEBHOOK_INVALID', 'Webhook is not configured'));
      }
      const raw = request.body as Buffer;
      if (!Buffer.isBuffer(raw)) fail(400, 'BILLING_WEBHOOK_INVALID', 'Missing webhook body');
      const provided = String(request.headers['x-webhook-signature'] ?? '');
      const expected = createHmac('sha256', config.webhookSecret).update(raw).digest('hex');
      const left = Buffer.from(sha256(provided), 'hex');
      const right = Buffer.from(sha256(expected), 'hex');
      if (!provided || !timingSafeEqual(left, right)) {
        fail(400, 'BILLING_WEBHOOK_INVALID', 'Invalid webhook signature');
      }
      const payload = JSON.parse(raw.toString('utf8')) as {
        eventId?: string; invoiceId?: string; amountIdr?: number;
      };
      const invoiceId = payload.invoiceId ?? '';
      const { provider } = request.params as { provider: string };

      // Store in webhook_events for retry logic
      const webhookId = newId();
      db.prepare(`INSERT INTO webhook_events (id, provider, payload_json, status, attempts, next_retry_at, created_at)
        VALUES (?, ?, ?, 'PENDING', 0, ?, ?)`)
        .run(webhookId, provider, JSON.stringify(payload), scheduleNextRetry(0), nowIso());

      // Try to process immediately
      const apply = db.transaction(() => {
        const row = db.prepare(`SELECT * FROM topup_events WHERE (provider = ? OR provider = 'internal') AND (provider_event_id = ? OR invoice_id = ? OR invoice_id = ? OR id = ?)`)
          .get(provider, payload.eventId ?? '', invoiceId, `inv_${invoiceId}`, payload.invoiceId ?? '') as
          { id: string; user_id: string; status: string; amount_idr: number; net_credited_micro_idr: number; signature_hash: string | null } | undefined;
        if (!row) fail(404, 'BILLING_INVOICE_NOT_FOUND', 'Invoice not found');
        if (row.status !== 'PENDING') return { status: row.status, duplicate: true };
        if (payload.amountIdr !== row.amount_idr) fail(400, 'BILLING_INVALID_AMOUNT', 'Webhook amount mismatch');
        db.prepare('UPDATE topup_events SET status = ?, provider_event_id = ?, signature_hash = ? WHERE id = ?')
          .run('PAID', payload.eventId ?? null, sha256(raw), row.id);
        creditWallet(db, row.user_id, BigInt(row.net_credited_micro_idr), `topup:${row.id}`);
        return { status: 'PAID', duplicate: false };
      });
      const result = apply.immediate();
      db.prepare("UPDATE webhook_events SET status = 'COMPLETED' WHERE id = ?").run(webhookId);
      return result;
    });
    done();
  };
  await app.register(webhookPlugin);

  // Midtrans-specific webhook (SHA-512 signature, not the HMAC webhook route above).
  // Before 28 Oct 2026 the Signature Secret Key equalled the Server Key; keep that fallback.
  app.post('/api/billing/webhook/midtrans', async (request) => {
    const signatureKey = config.midtransSignatureKey ?? config.midtransServerKey;
    if (!signatureKey) {
      throw new HttpError(503, envelope('BILLING_WEBHOOK_INVALID', 'Midtrans not configured'));
    }
    const payload = request.body as MidtransChargeResponse;
    if (!payload.order_id || !payload.signature_key) {
      fail(400, 'BILLING_WEBHOOK_INVALID', 'Invalid Midtrans payload');
    }
    if (!verifyMidtransSignature(payload, signatureKey)) {
      fail(400, 'BILLING_WEBHOOK_INVALID', 'Invalid Midtrans signature');
    }
    const invoiceId = payload.order_id;

    // Store in webhook_events for retry logic
    const webhookId = newId();
    db.prepare(`INSERT INTO webhook_events (id, provider, payload_json, status, attempts, next_retry_at, created_at)
      VALUES (?, ?, ?, 'PENDING', 0, ?, ?)`)
      .run(webhookId, 'midtrans', JSON.stringify(payload), scheduleNextRetry(0), nowIso());

    const apply = db.transaction(() => {
      const row = db.prepare(`SELECT * FROM topup_events WHERE id = ? AND provider = 'midtrans'`)
        .get(invoiceId) as
        { id: string; user_id: string; status: string; amount_idr: number; net_credited_micro_idr: number } | undefined;
      if (!row) fail(404, 'BILLING_INVOICE_NOT_FOUND', 'Invoice not found');
      if (row.status !== 'PENDING') return { status: row.status, duplicate: true };
      // Midtrans sends gross_amount as string, compare numerically
      if (Number(payload.gross_amount) !== row.amount_idr) fail(400, 'BILLING_INVALID_AMOUNT', 'Webhook amount mismatch');

      if (isSuccessfulPayment(payload)) {
        db.prepare("UPDATE topup_events SET status = ?, provider_event_id = ?, signature_hash = ? WHERE id = ?")
          .run('PAID', payload.transaction_id, payload.signature_key, row.id);
        creditWallet(db, row.user_id, BigInt(row.net_credited_micro_idr), `topup:${row.id}`);
        return { status: 'PAID', duplicate: false };
      }
      if (isFailedPayment(payload)) {
        db.prepare("UPDATE topup_events SET status = ?, provider_event_id = ?, signature_hash = ? WHERE id = ?")
          .run('FAILED', payload.transaction_id, payload.signature_key, row.id);
        return { status: 'FAILED', duplicate: false };
      }
      // Pending - keep as PENDING
      return { status: 'PENDING', duplicate: false };
    });
    const result = apply.immediate();
    db.prepare("UPDATE webhook_events SET status = 'COMPLETED' WHERE id = ?").run(webhookId);
    return result;
  });

  // Top-up via mw-pay: creates a payment intent and returns Snap redirect URL.
  // The actual journal writing (creditWallet + mw-pay ledger topUp) is deferred
  // to the Midtrans webhook handler (payment_intent.succeeded → creditWallet)
  // so that the deployment can be progressively wired without duplicating side effects.
  if (config.mwPayBaseUrl) {
    app.post('/api/billing/topup/mw-pay', async (request, reply) => {
      const body = request.body as { amountIdr: number; customerId: string; email?: string };
      if (!body.amountIdr || body.amountIdr <= 0) fail(400, 'BILLING_INVALID_AMOUNT', 'Amount must be a positive number');
      if (!body.customerId) fail(400, 'BILLING_INVALID_AMOUNT', 'customerId is required');

      const client = createMwPayClient(config);
      const intent = await client.createPaymentIntent(
        { customerId: body.customerId, amountMinor: BigInt(body.amountIdr) * 1_000_000n },
        `topup:${randomUUID()}`,
      );
      // Record the event as PENDING; the Midtrans webhook will later update it to PAID
      // and trigger creditWallet / mw-pay ledger topUp.
      const id = newId();
      assertSafeMicro(idrToMicro(body.amountIdr));
      db.prepare(`INSERT INTO topup_events (id, user_id, provider, invoice_id, amount_idr, net_credited_micro_idr, status, created_at)
        VALUES (?, ?, 'mw-pay', ?, ?, ?, 'PENDING', ?)`)
        .run(id, body.customerId, intent.id, body.amountIdr, Number(idrToMicro(body.amountIdr)), nowIso());

      return {
        checkoutUrl: intent.checkoutUrl,
        amountIdr: body.amountIdr,
        amountMinor: intent.amountMinor,
        id: intent.id,
        status: intent.status,
      };
    });
  }

  if (!config.isProduction && config.devSandbox) {
    app.post('/api/billing/sandbox/confirm', async (request, _request2) => {
      const body = request.body as { invoiceId: string };
      const claims = await requireUser(request, db, config);
      const tx = db.transaction(() => {
        const row = db.prepare('SELECT * FROM topup_events WHERE id = ? AND user_id = ?').get(body.invoiceId, claims.sub) as
          { id: string; user_id: string; status: string; net_credited_micro_idr: number } | undefined;
        if (!row) fail(404, 'BILLING_INVOICE_NOT_FOUND', 'Invoice not found');
        if (row.status !== 'PENDING') return { status: row.status };
        db.prepare("UPDATE topup_events SET status = 'PAID' WHERE id = ?").run(row.id);
        creditWallet(db, row.user_id, BigInt(row.net_credited_micro_idr), `topup:${row.id}`);
        return { status: 'PAID' };
      });
      return tx.immediate();
    });
  }
}

export function freshRequestId(): string {
  return randomUUID();
}
