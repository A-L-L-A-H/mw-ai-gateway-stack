# MW AI Gateway Stack

Production-ready AI gateway stack untuk Coolify dengan **Git-backed auto-deploy**.

## Stack Contents

| Service | Image | Internal Port | Purpose |
|---------|-------|---------------|---------|
| **omniroute** | `diegosouzapw/omniroute:latest` | 20128 | AI Gateway / Router (dashboard di `/dashboard`) |
| **omniroute-redis** | `redis:8.6.5-alpine` | 6379 | State & rate-limit backend untuk OmniRoute |
| **magpie** | `ghcr.io/yetone/magpie:latest` | 3430 | Upstream LLM provider (OpenAI-compatible) |
| **freellmapi** | `ghcr.io/tashfeenahmed/freellmapi:latest` | 3001 | Upstream LLM provider (multi-provider) |
| **ollama** | `ollama/ollama:latest` | 11434 | Local LLM inference engine |
| **calo-edge-api** | build (`apps/edge-api/Dockerfile`) | 4000 | CALO OpenAI-compatible Edge API (Fastify + Bun) |
| **calo-studio-web** | build (`apps/studio-web/Dockerfile`) | 80 | CALO SaaS Web Portal & visual flow Studio |

> **Catatan:** Magpie, FreeLLMAPI, dan Ollama **bukan otomatis menjadi provider OmniRoute** hanya karena berada di jaringan yang sama. Anda harus mengonfigurasikannya di dashboard OmniRoute (`/dashboard`) sebagai upstream provider dengan URL internal:
> - `http://magpie:3430`
> - `http://freellmapi:3001`
> - `http://ollama:11434`

## Prasyarat

- Coolify instance dengan **private GitHub org connector** sudah terhubung ke organisasi `A-L-L-A-H`.
- Wildcard DNS `*.e-isp.id` (Cloudflare Universal SSL 1-level subdomain) diarahkan ke IP server Coolify (`163.61.134.104`).

## Quick Start (Coolify)

1. **Buat resource Application (Docker Compose)** di Coolify:
   - Type: **Docker Compose**
   - Repository: `https://github.com/A-L-L-A-H/mw-ai-gateway-stack`
   - Branch: `main`
   - Compose file: `docker-compose.yml`

2. **Set Environment Variables** di Coolify (Environment → Variables):
   ```
   JWT_SECRET=<generate: openssl rand -hex 32>         # 64 hex chars
   API_KEY_SECRET=<generate: openssl rand -hex 32>     # 64 hex chars
   MAGPIE_WEB_KEY=<generate: openssl rand -hex 24>     # 48 hex chars ([A-Za-z0-9._~-])
   ENCRYPTION_KEY=<generate: openssl rand -hex 32>     # WAJIB 64 hex chars (32 bytes hex)
   # CALO SaaS (opsional; kosong = default)
   OMNIROUTE_API_KEY=                                  # Master API key OmniRoute untuk edge-api
   CALO_ADMIN_EMAIL=                                   # Email admin pertama (kosong = skip bootstrap)
   CALO_ADMIN_PASSWORD=                                # Password admin pertama
   BOOTSTRAP_HMAC_SECRET=                              # HMAC bootstrap (opsional)
   PAYMENT_WEBHOOK_SECRET=                             # HMAC webhook pembayaran (opsional)
   CORS_ORIGINS=                                       # Default: https://calo.e-isp.id
   ```

3. **Deploy**. Coolify akan:
   - Clone repo
   - Baca `docker-compose.yml`
   - Bangun dan start stack
   - Setiap `git push` ke `main` → **auto redeploy** (Git-backed auto update)

4. **Domain** (1-level subdomain di bawah `*.e-isp.id` agar lolos Cloudflare Universal SSL):
   - Engine OmniRoute (`omniroute` service, port `20128`): `https://calo-engine.e-isp.id:20128`
   - SaaS Web Portal (`calo-studio-web`, port `80`): `https://calo.e-isp.id`
   - OpenAI-Compatible Edge API (`calo-edge-api`, port `4000`): `https://calo-api.e-isp.id`

## Secret Generation

```bash
# JWT_SECRET, API_KEY_SECRET, ENCRYPTION_KEY wajib 64 hex chars (freellmapi strict hex validation)
openssl rand -hex 32

# MAGPIE_WEB_KEY minimal 16 char aman di [A-Za-z0-9._~-]
openssl rand -hex 24
```

> **Peringatan:** Jangan pakai `openssl rand -base64 32` untuk `ENCRYPTION_KEY` atau `MAGPIE_WEB_KEY` — karakter `+`, `/`, `=` dan panjang 44-char akan membuat container `freellmapi` dan `magpie` crash-loop saat startup.

Jangan pernah commit file `.env` dengan nilai asli. Hanya `.env.example` yang masuk repo.

## Health Checks

- OmniRoute: `GET https://calo-engine.e-isp.id/healthz` (`ok`) & `/api/health`
- Redis: `redis-cli ping` (internal healthcheck)
- Magpie/FreeLLMAPI/Ollama: cek log container respective
- CALO Edge API: `GET /health` (internal healthcheck, `bun -e fetch`)
- CALO Studio Web: `wget -qO- http://127.0.0.1:80/` (internal healthcheck)

## CALO SaaS Services

- `calo-edge-api` (`apps/edge-api/Dockerfile`, port internal `4000`) menyimpan state di named volume `calo-edge-data` (`/app/data/calo.sqlite`), memakai Redis internal, dan mem-proxy request ke `http://omniroute:20128`. Service ini menunggu Redis healthy sebelum start.
- `calo-studio-web` (`apps/studio-web/Dockerfile`, port internal `80`) dibangun dengan build args `VITE_API_BASE=https://calo-api.e-isp.id`, `VITE_APP_ORIGIN=https://calo.e-isp.id`, `VITE_DEV_SANDBOX=false`, dan menunggu `calo-edge-api` healthy sebelum start.
- `DEV_SANDBOX_ENABLED` dan `VITE_DEV_SANDBOX` dikunci `false` di compose untuk produksi; jangan diaktifkan di deploy publik.
- Buat master API key OmniRoute di dashboard (`calo-engine.e-isp.id`) lalu isi `OMNIROUTE_API_KEY` agar edge-api bisa memanggil engine.

## Port Exposure

- **Tidak ada host port binding (`ports:`) pada OmniRoute** — menggunakan `expose: ['20128']` agar tidak bentrok dengan service lain di host port `20128`, sementara Traefik Coolify menangani terminasi HTTPS ke port internal `20128`.
- Service lain (`redis`, `magpie`, `freellmapi`, `ollama`, `calo-edge-api`, `calo-studio-web`) **tidak expose port ke host**—diakses via nama service di jaringan internal `ai-gateway-net`.

## Update / Rollback

- **Update**: `git push origin main` → Coolify auto redeploy.
- **Rollback**: `git revert <commit>` lalu push, atau pilih deployment sebelumnya di Coolify UI.

## Struktur Repo

```
mw-ai-gateway-stack/
├── docker-compose.yml     # Stack definition (source of truth)
├── .env.example           # Template variabel wajib
├── .gitignore             # Mencegah .env masuk git
└── README.md              # File ini
```

## Troubleshooting

| Gejala | Penyebab Umum | Solusi |
|--------|---------------|--------|
| Deploy gagal "variable required" | Secret belum di-set di Coolify | Isi 4 env var wajib di Environment Variables (lihat daftar di atas) |
| OmniRoute crash loop | Redis belum healthy / `REDIS_URL` salah | Cek log `omniroute-redis`, pastikan healthcheck pass |
| `calo-edge-api` crash loop | `JWT_SECRET`, `ENCRYPTION_KEY`, atau image build gagal | Cek log container & Dockerfile `apps/edge-api/Dockerfile` |
| `calo-studio-web` tidak start | `calo-edge-api` belum healthy atau build args salah | Cek log `calo-edge-api` dan healthcheck-nya |
| Magpie/FreeLLMAPI 404 di OmniRoute | Belum ditambah sebagai provider | Buka `/dashboard` → Providers → Add |
| Ollama model tidak ada | Belum pull model | `docker exec -it <ollama-container> ollama pull <model-tag>` |
| DNS / TLS error pada subdomain 2-level (mis. `api.calo.e-isp.id`) | Cloudflare Universal SSL hanya cover 1-level `*.e-isp.id` | Gunakan 1-level subdomain (`calo.e-isp.id`, `calo-api.e-isp.id`, `calo-engine.e-isp.id`) |

---

**Dibuat untuk**: Moonwitness ecosystem · **Org**: `A-L-L-A-H` · **Stack type**: Docker Compose (Coolify)
