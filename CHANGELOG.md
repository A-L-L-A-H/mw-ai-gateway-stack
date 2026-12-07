# Changelog

All notable CALO changes are recorded here. Versions use Semantic Versioning; release tags use `vMAJOR.MINOR.PATCH`.

## [0.3.0] — 2026-12-07 — Webhook retry, engine health cron, paginated console

### Added

- Console paginated usage table: Time, Model, Flow, Tokens, Cost, Fallbacks, Latency columns; prev/next page controls.
- Webhook retry cron (`/api/admin/cron/webhook-retry`) with exponential backoff and dead-letter queue (`/api/admin/webhooks/dead-letter`).
- Engine health monitoring cron (`/api/admin/cron/engine-health`) with alert webhook on unhealthy engine.
- E2E test suite for full flow-to-billing loop (flow creation → chat execution → settlement → invoice webhook credit).

## [0.2.1] — 2026-12-07 — Midtrans Snap billing integration

### Added

- Midtrans Snap checkout integration: top-up endpoint returns `checkoutUrl` when Midtrans credentials are configured.
- Midtrans webhook handler at `/api/billing/webhook/midtrans` with SHA256 signature verification per Midtrans spec.
- Automatic settlement on `settlement`/`capture=accept` status; marks invoice `FAILED` on `deny`/`cancel`/`expire`/`capture=deny`; keeps `PENDING` for pending status.
- Midtrans configuration via `MIDTRANS_CLIENT_KEY`, `MIDTRANS_SERVER_KEY`, `MIDTRANS_IS_PRODUCTION` environment variables.
- Test coverage for Snap token creation, successful settlement webhook, failed payment webhook, and invalid signature rejection.

### Fixed

- Midtrans webhook now correctly verifies signature using `order_id + status_code + gross_amount + server_key` per Midtrans documentation.

## [0.2.0] — 2026-12-07 — Studio foundation hardening

### Fixed

- Routed Studio `/api/*` requests to the edge API on the Compose network, preserving the `/api/` prefix for Fastify routes and same-origin HttpOnly session cookies.
- Allowed bundled font data sources in the Studio Content Security Policy so the selected Space Grotesk and JetBrains Mono faces can load.
- Stripped query strings from SPA route matching so editing a saved flow no longer resolves to the 404 page.
- Added the missing Indonesian and English label for Admin Bootstrap.
- Used the shared tier configuration for completion-token limits instead of a second hard-coded tier table.
- Added pre-response streaming fallback attempts with per-route timeouts; fallback counts are included in stream billing telemetry.
- Added a loopback-only local Compose overlay and an installer that generates missing secrets without printing them.
- Enforced the admin model switchboard `enabled` flag: a disabled model no longer executes through a flow or on the direct chat path.
- Sized the authorization hold with the real prompt-token estimate, so a long prompt cannot settle beyond the amount reserved.
- Returned refunds to the same buckets the hold came from (promo credit first, then cash), keeping settlement symmetric with pre-authorization.
- Enforced the free-tier daily token quota for `PENGANGGURAN` accounts inside the same atomic hold transaction.
- Removed leaked Chinese characters from the Indonesian billing dictionary.
- Bounded list endpoints: `/api/usage` and `/api/billing/ledger` now take `limit` (default 50, max 1000) and `offset` instead of returning an unbounded result set.
- Rejected wallet writes that would push a balance past `Number.MAX_SAFE_INTEGER` micro-IDR, instead of silently rounding the stored amount.

### Documentation

- Reworked README around CALO's live deployment, local setup, operator setup, architecture, API quick start, security, and support boundaries.
- Added a bilingual user guide with account, key, API, balance, flow, billing, and troubleshooting instructions.
- Marked payment collection and full visual DAG execution as unfinished so customer-facing documentation does not imply those capabilities are ready.
- Stated plainly in the Studio and the copy deck that no payment gateway is connected and invoices are confirmed manually.
- Marked the SULTAN and SINDIKAT subscription tiers, multi-seat, white-label, SLA and priority-queue promises as roadmap, and reduced the documented payment methods to the six that are implemented.
- Linked the brand manifesto, SaaS spec and copy deck from the README.

### Known limits

- No payment-provider checkout is integrated; pending invoice records are confirmed manually by the operator.
- Flow Test Run validates graph structure; it does not execute router conditions or a full multi-node DAG.
- SULTAN and SINDIKAT tiers carry their configured rate limits, but no monthly subscription is billed and the associated features are roadmap.
- The app has been verified live at 0.1.0 before this release. Version 0.2.0 release verification is pending its promotion deployment.

### Verification evidence

- Prior production release: `85a22fc` (CALO SaaS initial release).
- Initial post-launch fix: `db752cd` (Redis startup graceful degradation), merged as `74e1d20`.
- Local verification for this release: `bun run build` — 3 typechecks, 52 Bun tests, 19 Vitest tests, all green.
- Installer verification: `scripts/install.ps1 -ConfigureOnly` generates four secrets of the expected length, is idempotent on re-run, and never prints secret values.
- Merged to main as `bb4a0ed` (PR #2). Production deployment and live verification pending Coolify deploy.
