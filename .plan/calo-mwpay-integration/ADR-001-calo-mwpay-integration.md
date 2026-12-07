# ADR-001 — CALO consumes mw-pay as a service, not as an embedded library

## Status

accepted

## Context

mw-pay (`A-L-L-A-H/mw-pay`) owns money state for the ecosystem: double-entry ledger, payment intents, usage holds, refunds. CALO (`mw-ai-gateway-stack`) still writes balances itself (`users.balance_micro_idr`, `wallet_ledger`, `wallet_holds`, `topup_events`).

Two consumers cannot both be writers of record for the same money. `mw-pay/docs/INTEGRATION.md` defines the migration order: top-up, promo grant, pre-authorization, settlement, refund.

An earlier draft of the CALO-side client was written from memory of the mw-pay API rather than from its source, so it declared response shapes (`status: 'PENDING'`, `captureHold` returning `actualMinor`/`cashMinor`/`promoMinor`) that the real server never returns, used HMAC where mw-pay signs with `sha256(payload + secret)`, and sent `method` / `requestId` fields the server's TypeBox schemas reject or ignore.

## Decision

1. **The CALO client is typed against the real mw-pay wire contract**, read from `mw-pay/packages/api/src/server.ts` and `mw-pay/packages/api/src/worker.ts`, not from assumption.
2. **Amounts travel as decimal strings.** `amountMinor` is `bigint` in TypeScript and a string on the wire. Never a JSON number — JSON numbers cannot hold micro-IDR exactly.
3. **Every mutation carries an `Idempotency-Key`** of at least 8 characters; mw-pay rejects shorter keys with 400.
4. **`app_id` and `tenant_id` never appear in a request body.** They are bound to the bearer credential server-side.
5. **mw-pay failure surfaces as `MW_PAY_ERROR`** in the CALO error envelope with a generic message and CALO status 502; the upstream status appears in the message text only. Transport failure maps to `UPSTREAM_UNAVAILABLE` (502), timeout to `UPSTREAM_TIMEOUT` (504). The upstream response body and transport error text are never echoed — they can carry vendor identifiers, SQL, or internals.
6. **The webhook signature check matches mw-pay's scheme**: `sha256(payload + secret)`, compared in constant time.
7. **mw-pay is not yet wired into the CALO request path.** The client and its configuration exist; the wallet migration is a separate wave. Until mw-pay is the writer of record, CALO keeps its local wallet. The two must never credit the same event.

## Consequences

- `MW_PAY_ERROR` joins the shared error catalogue, so `apps/studio-web/src/i18n/{id,en}.ts` gain a translation and the existing "every error code is translated" test keeps its guarantee.
- `MW_PAY_BASE_URL`, `MW_PAY_TOKEN`, and `MW_PAY_WEBHOOK_SECRET` are read by `loadConfig`; all are optional, so an unconfigured CALO behaves exactly as before.
- The `packages/sdk` client in mw-pay has no `package.json` and is not publishable, so CALO cannot depend on it as a package yet. The local client in `apps/edge-api/src/lib/mw-pay.ts` is the interim shape; it should be replaced by the published SDK once mw-pay publishes one.
