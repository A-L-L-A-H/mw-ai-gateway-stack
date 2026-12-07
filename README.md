# CALO

**CALO — Calo Resmi AI Dunia. Lu punya masalah, kami punya jalur.**

One OpenAI-compatible endpoint, eight public CALO model IDs, a bilingual Indonesian/English studio, and an operator-controlled routing layer. The interface speaks street Indonesian; the service contract stays explicit about what is live and what still needs an operator.

| Surface | Live URL | Purpose |
|---|---|---|
| Studio | [calo.e-isp.id](https://calo.e-isp.id) | Account, API keys, playground, usage, billing shell, visual flow editor |
| API | [calo-api.e-isp.id](https://calo-api.e-isp.id) | OpenAI-compatible API, account API, Swagger docs |
| Engine | [calo-engine.e-isp.id](https://calo-engine.e-isp.id) | Operator-only routing engine |

## Release status

This release is **0.2.0 — Studio foundation**. The public app and health endpoints are live. The edge API, authentication, API-key management, request metering, wallet ledger, streaming proxy, model masking, and visual flow editor are implemented.

Two product areas still need operator integration before they can be sold as complete:

- **Payments:** the API creates pending invoices and, when Midtrans credentials are configured, returns a hosted Snap checkout URL. The Midtrans webhook settles paid invoices automatically; invoices on deployments without Midtrans remain operator-confirmed manually.
- **Visual flow execution:** flows can be saved, validated, and edited. The current test-run endpoint validates a graph; it does not execute router conditions or a multi-node DAG. Direct model calls and configured fallback chains are separate API behavior.

Routing also needs operator setup: configure the engine key and map each public CALO model to an available engine route before serving real completions. The app does not expose vendor model names in public model IDs.

## Start locally on Windows

Requirements: Windows PowerShell 5.1+ or PowerShell 7, Docker Desktop with Linux containers, and Bun 1.4.5+ for source checks.

```powershell
.\scripts\install.ps1
```

The installer creates `.env` from `.env.example` if needed, generates missing required secrets locally, validates the Compose file, then builds and starts the stack. It never prints generated secret values. To configure secrets without starting containers:

```powershell
.\scripts\install.ps1 -ConfigureOnly
```

The installer applies `docker-compose.local.yml`, which binds only loopback ports: Studio at `http://localhost:8080`, API at `http://localhost:4000`, and API docs at `http://localhost:4000/docs`. Production Coolify uses `docker-compose.yml` alone and publishes no service ports to the host. To run the code checks:

```powershell
bun install
bun run build
```

## Deploy with Coolify

Create a Docker Compose application for this repository, branch `main`, Compose file `docker-compose.yml`. Set the four required secrets in Coolify; `.env` remains outside Git:

- `JWT_SECRET` — 32 random bytes encoded as 64 hex characters.
- `API_KEY_SECRET` — 32 random bytes encoded as 64 hex characters.
- `MAGPIE_WEB_KEY` — 24 random bytes encoded as 48 hex characters.
- `ENCRYPTION_KEY` — 32 random bytes encoded as 64 hex characters.

Optional CALO values are documented in [.env.example](.env.example). Set `OMNIROUTE_API_KEY` to the engine's server-side API key, then configure the engine URL and model routes through the admin console. `CALO_ADMIN_EMAIL` and `CALO_ADMIN_PASSWORD` seed the first admin when both are set; use a password of at least 12 characters.

Coolify binds these one-level subdomains to Compose services:

- `calo.e-isp.id` → `calo-studio-web:80`
- `calo-api.e-isp.id` → `calo-edge-api:4000`
- `calo-engine.e-isp.id` → `omniroute:20128`

The studio nginx proxies `/api/*` to the edge API on the internal Compose network. The API host remains available for external SDK clients and `/docs`.

## API quick start

Create an account in the Studio, issue an API key, then call the standard endpoint:

```powershell
$env:CALO_API_KEY = "<your CALO key>"
curl.exe https://calo-api.e-isp.id/v1/chat/completions `
  -H "Authorization: Bearer $env:CALO_API_KEY" `
  -H "Content-Type: application/json" `
  -d '{"model":"calo-tuyul","messages":[{"role":"user","content":"Ringkas manfaat API yang kompatibel OpenAI."}]}'
```

Available public model IDs: `calo-tuyul`, `calo-kilat`, `calo-santai`, `calo-baperan`, `calo-nembak`, `calo-preman`, `calo-sakti`, and `calo-orang-dalem`. Check the live catalog with `GET /v1/models`. Public IDs and response metadata are sanitized by CALO; they do not reveal engine provider names.

Full endpoint documentation: [calo-api.e-isp.id/docs](https://calo-api.e-isp.id/docs). Product workflow and current limitations: [User Guide](docs/USER_GUIDE.md).

## Architecture

```text
OpenAI SDK / CALO Studio
          │ HTTPS
          ▼
CALO Edge API :4000 ───── SQLite WAL + wallet ledger
          │                 Redis rate limiting
          │ internal network
          ▼
OmniRoute :20128 ───────── configured model routes
          │
          ├── Magpie
          ├── FreeLLMAPI
          └── Ollama

CALO Studio nginx :80 ─── /api/* → CALO Edge API :4000
```

- `packages/calo-core` — shared model catalog, schemas, money math, flow validation and redaction.
- `apps/edge-api` — Fastify API, sessions, keys, wallet, streaming, billing webhook and admin endpoints.
- `apps/studio-web` — React studio, bilingual dictionaries, charts, playground and flow editor.
- `docker-compose.yml` — existing engine stack plus CALO services; persistent SQLite data uses `calo-edge-data`.

Brand and product references:

- [Brand Manifesto](BRAND_MANIFESTO.md) — why CALO exists and who it is for.
- [SaaS Spec](CALO_SAAS_SPEC.md) — tiers, pricing and unit economics, with shipped vs roadmap status.
- [Copy Deck](COPY.md) — the approved bilingual voice and messaging.
- [User Guide](docs/USER_GUIDE.md) — step-by-step product walkthrough and current limitations.

## Health and operations

- `GET https://calo.e-isp.id/` — Studio document.
- `GET https://calo-api.e-isp.id/health` — edge API health.
- `GET https://calo-api.e-isp.id/docs` — API reference.
- `GET https://calo-engine.e-isp.id/healthz` — engine health.
- Check Coolify deployment logs and container health before calling a release live.

Useful commands from the repository root:

```powershell
bun run typecheck
bun test
bun run build
```

## Security and data

- Never commit `.env`, API keys, webhook secrets, or generated credentials. `.env` is ignored; `.env.example` contains blank values only.
- Studio sessions use an HttpOnly cookie. The browser does not persist session JWTs or full API keys.
- API keys are shown once and stored as hashes. Wallet holds and settlement are atomic in SQLite.
- Keep the engine admin surface isolated on `calo-engine.e-isp.id`; publish only the Studio and CALO API hosts to customers.
- Do not expose underlying engine/provider names in customer-facing copy, API responses, logs, or screenshots.

## Known limits

- Payment collection is not integrated; pending invoices cannot be paid from the product yet.
- Flow editor test-run validates graph structure only. Router-condition and DAG execution are not implemented.
- A single edge API instance uses local SQLite. For multi-instance scale-out, migrate state and idempotency to a shared transactional database before adding replicas.
- Redis absence now degrades rate limiting to the Fastify process-local store; this preserves API health but no longer shares limits across replicas.

## Troubleshooting

| Symptom | Check |
|---|---|
| Studio login/API actions show HTML or a 404 | Confirm the Studio nginx `/api/` proxy points to `calo-edge-api:4000` and both services share `ai-gateway-net`. |
| API health is 200 but completions return `UPSTREAM_NOT_CONFIGURED` | Set `OMNIROUTE_API_KEY`, verify the engine URL, then test engine connectivity in Admin. |
| Completions fail for one public model | Confirm that model is enabled and its engine route is configured. |
| Studio or API deployment is unhealthy | Inspect Coolify deployment logs; edge API requires Redis healthy at startup in the current Compose dependency. |
| Browser fonts fall back unexpectedly | Check Studio CSP permits self-hosted font assets and bundled `data:` font sources. |
| Top-up remains pending | Payment checkout is not integrated in this release; do not send money to a pending invoice. |

## Versioning and releases

Release versions are tagged as `vMAJOR.MINOR.PATCH`. Each release is one coherent change with its own changelog entry and verification evidence. See [CHANGELOG.md](CHANGELOG.md). Production changes flow through a reviewed `dev` → `main` promotion; Coolify deploys `main`.
