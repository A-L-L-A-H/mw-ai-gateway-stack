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

> **Catatan:** Magpie, FreeLLMAPI, dan Ollama **bukan otomatis menjadi provider OmniRoute** hanya karena berada di jaringan yang sama. Anda harus mengonfigurasikannya di dashboard OmniRoute (`/dashboard`) sebagai upstream provider dengan URL internal:
> - `http://magpie:3430`
> - `http://freellmapi:3001`
> - `http://ollama:11434`

## Prasyarat

- Coolify instance dengan **private GitHub org connector** sudah terhubung ke organisasi `A-L-L-A-H`.
- DNS `omniroute.e-isp.id` sudah diarahkan ke IP server Coolify (`163.61.134.104`).

## Quick Start (Coolify)

1. **Buat resource Service** di Coolify:
   - Type: **Docker Compose**
   - Repository: `https://github.com/A-L-L-A-H/mw-ai-gateway-stack`
   - Branch: `main`
   - Compose file: `docker-compose.yml`
   - Build pack: `nixpacks` (default)

2. **Set Environment Variables** di Coolify (Environment → Variables):
   ```
   JWT_SECRET=<generate: openssl rand -base64 32>
   API_KEY_SECRET=<generate: openssl rand -base64 32>
   MAGPIE_WEB_KEY=<generate: openssl rand -base64 32>
   ENCRYPTION_KEY=<generate: openssl rand -base64 32>  # 32 bytes base64
   ```

3. **Deploy**. Coolify akan:
   - Clone repo
   - Baca `docker-compose.yml`
   - Bangun dan start stack
   - Setiap `git push` ke `main` → **auto redeploy** (Git-backed auto update)

4. **Domain**: Set custom domain `omniroute.e-isp.id` pada service application OmniRoute di Coolify (atau gunakan `manage_dns` kalau DNS provider sudah terhubung).

## Secret Generation

```bash
# Semua secret minimal 32 bytes base64
openssl rand -base64 32
```

Jangan pernah commit file `.env` dengan nilai asli. Hanya `.env.example` yang masuk repo.

## Health Checks

- OmniRoute: `GET http://<host>:20128/healthz` (atau redirect ke `/dashboard`)
- Redis: `redis-cli ping` (internal healthcheck)
- Magpie/FreeLLMAPI/Ollama: cek log container respective

## Port Exposure

- **Hanya OmniRoute port 20128** yang di-expose ke host (Coolify Traefik handle SSL/terminasi).
- Service lain **tidak expose port ke host**—diakses via nama service di jaringan `ai-gateway-net`.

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
| Deploy gagal "variable required" | Secret belum di-set di Coolify | Isi 4 env var di Environment Variables |
| OmniRoute crash loop | Redis belum healthy / `REDIS_URL` salah | Cek log `omniroute-redis`, pastikan healthcheck pass |
| Magpie/FreeLLMAPI 404 di OmniRoute | Belum ditambah sebagai provider | Buka `/dashboard` → Providers → Add |
| Ollama model tidak ada | Belum pull model | `docker exec -it <ollama-container> ollama pull llama3.1:8b` |
| DNS tidak resolve | A record belum dibuat | Buat `omniroute.e-isp.id` → `163.61.134.104` di DNS provider |

---

**Dibuat untuk**: Moonwitness ecosystem · **Org**: `A-L-L-A-H` · **Stack type**: Docker Compose (Coolify)
