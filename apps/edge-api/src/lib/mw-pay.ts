import { createHash } from 'node:crypto';
import type { AppConfig } from '../config.ts';
import { newId } from '../db.ts';
import { HttpError, envelope } from '../security.ts';

/** Amount in micro-IDR (1 IDR = 1_000_000 micro) */
export type MinorUnits = bigint;

/**
 * mw-pay client for CALO edge-api.
 *
 * Wire contract (see mw-pay packages/api/src/server.ts):
 * - amounts travel as decimal strings, never JSON numbers
 * - every mutation carries an `Idempotency-Key` header (>= 8 chars, server rejects shorter)
 * - app_id / tenant_id come from the bearer credential, never from the body
 */
export class MwPayClient {
  private baseUrl: string;
  private token: string;

  constructor(config: AppConfig) {
    this.baseUrl = (config.mwPayBaseUrl ?? 'https://pay.e-isp.id').replace(/\/$/, '');
    this.token = config.mwPayToken ?? '';
  }

  private async request<T>(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: `Bearer ${this.token}`,
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      // The upstream body is not echoed: it can carry vendor identifiers, SQL, or internals.
      throw new HttpError(response.status, envelope('MW_PAY_ERROR', `Payment service request failed (${response.status})`, newId()));
    }
    return response.json() as Promise<T>;
  }

  /** Create a customer in mw-pay if not exists (idempotent on external_ref). */
  async ensureCustomer(userId: string, email?: string): Promise<{ id: string }> {
    return this.request<{ id: string }>('POST', '/v1/customers', {
      externalRef: userId,
      email,
    }, `customer:${userId}`);
  }

  /** Wallet balance for a customer. */
  async getBalance(customerId: string): Promise<{
    customerId: string;
    cashMinor: string;
    promoMinor: string;
    heldMinor: string;
    availableMinor: string;
    currency: string;
  }> {
    return this.request('GET', `/v1/customers/${encodeURIComponent(customerId)}/balance`);
  }

  /** Create a payment intent for top-up. `checkoutUrl` is the Midtrans Snap redirect. */
  async createPaymentIntent(params: {
    customerId: string;
    amountMinor: MinorUnits;
    invoiceId?: string;
    provider?: string;
  }, idempotencyKey: string): Promise<{
    id: string;
    status: string;
    amountMinor: string;
    checkoutUrl: string | null;
    replayed: boolean;
  }> {
    const payload: Record<string, unknown> = {
      customerId: params.customerId,
      amountMinor: params.amountMinor.toString(),
    };
    if (params.invoiceId) payload.invoiceId = params.invoiceId;
    if (params.provider) payload.provider = params.provider;
    return this.request('POST', '/v1/payment-intents', payload, idempotencyKey);
  }

  /** Create a hold (pre-authorization) for usage. */
  async createHold(params: {
    customerId: string;
    requestId: string;
    amountMinor: MinorUnits;
  }): Promise<{
    id: string;
    customerId: string;
    amountMinor: string;
    status: 'HELD' | 'CAPTURED' | 'VOID';
    replayed: boolean;
  }> {
    return this.request('POST', '/v1/holds', {
      customerId: params.customerId,
      requestId: params.requestId,
      amountMinor: params.amountMinor.toString(),
    });
  }

  /** Capture a hold with actual usage. Promo is consumed first. */
  async captureHold(holdId: string, params: {
    actualMinor: MinorUnits;
  }): Promise<{
    holdId: string;
    status: string;
    cashMinor: string;
    promoMinor: string;
    overdrawn: boolean;
    replayed: boolean;
    journalId: string | null;
  }> {
    return this.request('POST', `/v1/holds/${encodeURIComponent(holdId)}/capture`, {
      actualMinor: params.actualMinor.toString(),
    });
  }

  /** Void a hold (no capture). */
  async voidHold(holdId: string): Promise<{ holdId: string; status: 'VOID'; replayed: boolean }> {
    return this.request('POST', `/v1/holds/${encodeURIComponent(holdId)}/void`);
  }

  /** Create a refund. */
  async createRefund(params: {
    customerId: string;
    amountMinor: MinorUnits;
    reason?: string;
  }, idempotencyKey: string): Promise<{ journalId: string; replayed: boolean }> {
    const payload: Record<string, unknown> = {
      customerId: params.customerId,
      amountMinor: params.amountMinor.toString(),
    };
    if (params.reason) payload.reason = params.reason;
    return this.request('POST', '/v1/refunds', payload, idempotencyKey);
  }

  /**
   * Verify a mw-pay outbox webhook signature.
   * mw-pay signs with sha256(payload + secret), not HMAC (packages/api/src/worker.ts).
   */
  static verifySignature(payload: string, signature: string, secret: string): boolean {
    const expected = createHash('sha256').update(payload + secret).digest('hex');
    return expected === signature;
  }
}

/** Create mw-pay client from config (helper) */
export function createMwPayClient(config: AppConfig): MwPayClient {
  return new MwPayClient(config);
}
