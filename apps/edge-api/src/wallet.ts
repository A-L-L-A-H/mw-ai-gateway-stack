import { CALO_MODELS, MODEL_IDS, TIER_CONFIG, calculatePreauthMicroIdr, calculateTokenCostMicro, isModelId, type ModelId, type TierId } from '@calo/core';
import type { Db } from './db.ts';
import { newId, nowIso } from './db.ts';

export interface WalletRow {
  id: string;
  tier: TierId;
  balance_micro_idr: number;
  promo_credit_micro_idr: number;
  overdraft_flagged: number;
}

export interface WalletResult {
  userId: string;
  settledMicroIdr: bigint;
  billedMicroIdr: bigint;
  overdrawn: boolean;
  refundMicroIdr: bigint;
}

export interface PreauthResult {
  holdId: string;
  requestId: string;
  holdMicroIdr: bigint;
  maxTokens: number;
}

interface HoldRow {
  id: string;
  amount_micro_idr: number;
  promo_micro_idr: number;
  cash_micro_idr: number;
  status: string;
}

function readUser(db: Db, userId: string): WalletRow {
  const user = db.prepare('SELECT id, tier, balance_micro_idr, promo_credit_micro_idr, overdraft_flagged FROM users WHERE id = ?')
    .get(userId) as WalletRow | undefined;
  if (!user) throw new Error('user not found');
  return user;
}

/**
 * Balances are persisted as SQLite INTEGER but travel as JS numbers, so any
 * value past 2^53-1 micro-IDR would silently round. Refuse instead.
 */
export const MAX_SAFE_MICRO_IDR = BigInt(Number.MAX_SAFE_INTEGER);

export function assertSafeMicro(value: bigint): number {
  if (value < 0n || value > MAX_SAFE_MICRO_IDR) throw new Error('balance out of safe range');
  return Number(value);
}

function readHold(db: Db, userId: string, requestId: string): HoldRow | undefined {
  return db.prepare('SELECT id, amount_micro_idr, promo_micro_idr, cash_micro_idr, status FROM wallet_holds WHERE request_id = ? AND user_id = ?')
    .get(requestId, userId) as HoldRow | undefined;
}

export function creditWallet(db: Db, userId: string, microIdr: bigint, requestId: string): boolean {
  const tx = db.transaction(() => {
    const existing = db.prepare("SELECT id FROM wallet_ledger WHERE request_id = ? AND type = 'topup'").get(requestId);
    if (existing) return false;
    const user = readUser(db, userId);
    const next = assertSafeMicro(BigInt(user.balance_micro_idr) + microIdr);
    db.prepare('UPDATE users SET balance_micro_idr = ? WHERE id = ?').run(next, userId);
    db.prepare(`INSERT INTO wallet_ledger (id, user_id, request_id, type, amount_micro_idr, balance_after_micro_idr, created_at)
      VALUES (?, ?, ?, 'topup', ?, ?, ?)`).run(newId(), userId, requestId, Number(microIdr), next, nowIso());
    return true;
  });
  return tx.immediate();
}

export function creditPromoWallet(db: Db, userId: string, microIdr: bigint, requestId: string): boolean {
  const tx = db.transaction(() => {
    const existing = db.prepare("SELECT id FROM wallet_ledger WHERE request_id = ? AND type = 'promo'").get(requestId);
    if (existing) return false;
    const user = readUser(db, userId);
    const nextPromo = assertSafeMicro(BigInt(user.promo_credit_micro_idr) + microIdr);
    db.prepare('UPDATE users SET promo_credit_micro_idr = ? WHERE id = ?').run(nextPromo, userId);
    db.prepare(`INSERT INTO wallet_ledger (id, user_id, request_id, type, amount_micro_idr, balance_after_micro_idr, created_at)
      VALUES (?, ?, ?, 'promo', ?, ?, ?)`).run(newId(), userId, requestId, Number(microIdr), nextPromo, nowIso());
    return true;
  });
  return tx.immediate();
}

/**
 * Authorization hold: reserves the funds atomically (BEGIN IMMEDIATE) so two
 * concurrent requests can never spend the same balance. Promo credit is taken
 * first, then cash; the split is stored on the hold so settlement can return
 * exactly what was reserved — and nothing more.
 */
export function preauthorize(db: Db, userId: string, modelId: ModelId, tier: TierId, requestedMaxTokens: number | undefined, requestId: string, estimatedPromptTokens: number = 0): PreauthResult {
  const model = CALO_MODELS[modelId];
  const tierMax = TIER_CONFIG[tier].tierMaxTokens;
  const bounded = Math.max(1, Math.min(requestedMaxTokens ?? 1024, model.defaultMaxCompletionTokens, tierMax));
  const holdMicroIdr = calculatePreauthMicroIdr(modelId, bounded) + calculateTokenCostMicro(modelId, Math.max(0, estimatedPromptTokens), 0);
  const tx = db.transaction(() => {
    if (readHold(db, userId, requestId)) throw new Error('duplicate request id');
    const user = readUser(db, userId);
    if (user.overdraft_flagged) throw new Error('wallet overdrawn');

    // Enforce free-tier daily quota for PENGANGGURAN users
    if (tier === 'PENGANGGURAN' && model.freeQuotaDailyTokens > 0) {
      const today = new Date().toISOString().slice(0, 10);
      const used = db.prepare(
        `SELECT COALESCE(SUM(prompt_tokens + completion_tokens), 0) AS used
         FROM usage_logs WHERE user_id = ? AND model_id = ? AND date(created_at) = date(?)`
      ).get(userId, modelId, today) as { used: number };
      if (used.used >= model.freeQuotaDailyTokens) {
        throw new Error('daily quota exhausted');
      }
    }

    const balance = BigInt(user.balance_micro_idr);
    const promo = BigInt(user.promo_credit_micro_idr);
    if (balance + promo < holdMicroIdr) throw new Error('insufficient balance');
    const promoHeld = promo < holdMicroIdr ? promo : holdMicroIdr;
    const cashHeld = holdMicroIdr - promoHeld;
    const nextBalance = balance - cashHeld;
    const nextPromo = promo - promoHeld;
    db.prepare('UPDATE users SET balance_micro_idr = ?, promo_credit_micro_idr = ? WHERE id = ?')
      .run(assertSafeMicro(nextBalance), assertSafeMicro(nextPromo), userId);
    const holdId = newId();
    db.prepare(`INSERT INTO wallet_holds (id, request_id, user_id, amount_micro_idr, promo_micro_idr, cash_micro_idr, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'HELD', ?)`)
      .run(holdId, requestId, userId, Number(holdMicroIdr), Number(promoHeld), Number(cashHeld), nowIso());
    db.prepare(`INSERT INTO wallet_ledger (id, user_id, request_id, type, amount_micro_idr, balance_after_micro_idr, created_at)
      VALUES (?, ?, ?, 'preauth', ?, ?, ?)`)
      .run(newId(), userId, requestId, Number(holdMicroIdr), assertSafeMicro(nextBalance + nextPromo), nowIso());
    return { holdId, requestId, holdMicroIdr, maxTokens: bounded };
  });
  return tx.immediate();
}

/**
 * Idempotent settlement against the recorded hold. The unused part of the hold
 * is returned to the buckets it came from (promo first, then cash) so a refund
 * mirrors the pre-authorization split. An overage debits promo then cash,
 * clamps at zero and records OVERDRAFT instead of violating the non-negative
 * balance constraint.
 */
export function settle(db: Db, input: {
  userId: string;
  requestId: string;
  modelId: ModelId;
  promptTokens: number;
  completionTokens: number;
  holdMicroIdr: bigint;
  fallbackAttempts: number;
  latencyMs: number;
  keyId?: string;
  routeAlias?: string;
}): WalletResult {
  const actual = calculateTokenCostMicro(input.modelId, input.promptTokens, input.completionTokens);
  const cogs = (BigInt(input.promptTokens) * CALO_MODELS[input.modelId].cogsInputMicroIdrPerMillion +
    BigInt(input.completionTokens) * CALO_MODELS[input.modelId].cogsOutputMicroIdrPerMillion) / 1_000_000n;
  const tx = db.transaction(() => {
    const done = db.prepare("SELECT id FROM wallet_ledger WHERE request_id = ? AND type = 'settle'").get(input.requestId);
    if (done) {
      const row = db.prepare('SELECT billed_micro_idr FROM usage_logs WHERE request_id = ?').get(input.requestId) as { billed_micro_idr: number } | undefined;
      return { userId: input.userId, settledMicroIdr: 0n, billedMicroIdr: BigInt(row?.billed_micro_idr ?? 0), overdrawn: false, refundMicroIdr: 0n };
    }
    const user = readUser(db, input.userId);
    const hold = readHold(db, input.userId, input.requestId);
    if (hold?.status === 'REFUNDED') {
      return { userId: input.userId, settledMicroIdr: 0n, billedMicroIdr: 0n, overdrawn: false, refundMicroIdr: 0n };
    }
    const held = hold?.status === 'HELD' ? BigInt(hold.amount_micro_idr) : 0n;
    const promoHeld = hold?.status === 'HELD' ? BigInt(hold.promo_micro_idr) : 0n;
    let nextBalance = BigInt(user.balance_micro_idr);
    let nextPromo = BigInt(user.promo_credit_micro_idr);
    let overdrawn = false;
    let overdrawAmount = 0n;
    let refund = 0n;

    if (actual < held) {
      refund = held - actual;
      const promoRefund = promoHeld < refund ? promoHeld : refund;
      const cashRefund = refund - promoRefund;
      nextPromo += promoRefund;
      nextBalance += cashRefund;
      db.prepare(`INSERT INTO wallet_ledger (id, user_id, request_id, type, amount_micro_idr, balance_after_micro_idr, created_at)
        VALUES (?, ?, ?, 'refund', ?, ?, ?)`)
        .run(newId(), input.userId, input.requestId, Number(refund), assertSafeMicro(nextBalance + nextPromo), nowIso());
    } else if (actual > held) {
      const extra = actual - held;
      const fromPromo = nextPromo < extra ? nextPromo : extra;
      nextPromo -= fromPromo;
      const fromBalance = extra - fromPromo;
      if (fromBalance > nextBalance) {
        overdrawAmount = fromBalance - nextBalance;
        nextBalance = 0n;
        overdrawn = true;
      } else {
        nextBalance -= fromBalance;
      }
    }
    db.prepare('UPDATE users SET balance_micro_idr = ?, promo_credit_micro_idr = ?, overdraft_flagged = ? WHERE id = ?')
      .run(assertSafeMicro(nextBalance), assertSafeMicro(nextPromo), overdrawn ? 1 : user.overdraft_flagged, input.userId);
    if (hold?.status === 'HELD') {
      db.prepare("UPDATE wallet_holds SET status = 'SETTLED' WHERE id = ?").run(hold.id);
    }

    const totalAfterPromo = nextPromo + nextBalance;
    db.prepare(`INSERT INTO wallet_ledger (id, user_id, request_id, type, amount_micro_idr, balance_after_micro_idr, created_at)
      VALUES (?, ?, ?, 'settle', ?, ?, ?)`)
      .run(newId(), input.userId, input.requestId, Number(actual), assertSafeMicro(totalAfterPromo), nowIso());
    if (overdrawn) {
      db.prepare(`INSERT INTO wallet_ledger (id, user_id, request_id, type, amount_micro_idr, balance_after_micro_idr, created_at)
        VALUES (?, ?, ?, 'OVERDRAFT', ?, 0, ?)`)
        .run(newId(), input.userId, input.requestId, Number(overdrawAmount), nowIso());
    }
    db.prepare(`INSERT INTO usage_logs (id, user_id, key_id, request_id, model_id, route_alias, prompt_tokens, completion_tokens, billed_micro_idr, cost_micro_idr, fallback_attempts, latency_ms, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(newId(), input.userId, input.keyId ?? null, input.requestId, input.modelId, input.routeAlias ?? null,
        input.promptTokens, input.completionTokens, Number(actual), Number(cogs), input.fallbackAttempts, input.latencyMs, nowIso());
    return { userId: input.userId, settledMicroIdr: actual, billedMicroIdr: actual, overdrawn, refundMicroIdr: refund };
  });
  return tx.immediate();
}

/**
 * Returns a still-held reservation in full (upstream failed before any token
 * was consumed). No usage row is written: nothing was served.
 */
export function refundHold(db: Db, input: { userId: string; requestId: string }): bigint {
  const tx = db.transaction(() => {
    const hold = readHold(db, input.userId, input.requestId);
    if (!hold || hold.status !== 'HELD') return 0n;
    const user = readUser(db, input.userId);
    const amount = BigInt(hold.amount_micro_idr);
    const nextBalance = BigInt(user.balance_micro_idr) + BigInt(hold.cash_micro_idr);
    const nextPromo = BigInt(user.promo_credit_micro_idr) + BigInt(hold.promo_micro_idr);
    db.prepare('UPDATE users SET balance_micro_idr = ?, promo_credit_micro_idr = ? WHERE id = ?')
      .run(assertSafeMicro(nextBalance), assertSafeMicro(nextPromo), input.userId);
    db.prepare("UPDATE wallet_holds SET status = 'REFUNDED' WHERE id = ?").run(hold.id);
    db.prepare(`INSERT INTO wallet_ledger (id, user_id, request_id, type, amount_micro_idr, balance_after_micro_idr, created_at)
      VALUES (?, ?, ?, 'refund', ?, ?, ?)`)
      .run(newId(), input.userId, input.requestId, Number(amount), assertSafeMicro(nextBalance + nextPromo), nowIso());
    return amount;
  });
  return tx.immediate();
}

export function resolveFlowModels(db: Db, alias: string, userId: string): { modelId: ModelId; timeoutMs: number }[] {
  const row = db.prepare('SELECT graph_json FROM flows WHERE alias = ? AND user_id = ?').get(alias, userId) as { graph_json: string } | undefined;
  if (!row) throw new Error('flow not found');
  const graph = JSON.parse(row.graph_json) as { nodes: { type: string; config: { modelId?: string; timeoutMs?: number; prompt?: string } }[] };
  const disabledRows = db.prepare('SELECT model_id FROM model_routes WHERE enabled = 0').all() as { model_id: string }[];
  const disabled = new Set(disabledRows.map((r) => r.model_id));
  const chain = graph.nodes
    .filter((node) => (node.type === 'model' || node.type === 'fallback') && isModelId(node.config.modelId) && !disabled.has(node.config.modelId as ModelId))
    .map((node) => ({ modelId: node.config.modelId as ModelId, timeoutMs: node.config.timeoutMs ?? 5_000 }));
  if (chain.length === 0) throw new Error('flow has no enabled model');
  return chain;
}

export function flowGuardPrompt(db: Db, alias: string, userId: string): string | null {
  const row = db.prepare('SELECT graph_json FROM flows WHERE alias = ? AND user_id = ?').get(alias, userId) as { graph_json: string } | undefined;
  if (!row) return null;
  const graph = JSON.parse(row.graph_json) as { nodes: { type: string; config: { prompt?: string } }[] };
  return graph.nodes.find((node) => node.type === 'guard' && node.config.prompt)?.config.prompt ?? null;
}

export function modelIds(): readonly ModelId[] {
  return MODEL_IDS;
}
