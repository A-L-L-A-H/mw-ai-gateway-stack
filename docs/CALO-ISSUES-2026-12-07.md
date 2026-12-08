# CALO Issues & Condition Report — 2026-12-07

Status diverifikasi langsung di produksi (`https://calo-api.e-isp.id`) dan Coolify MCP.

## Ringkasan eksekutif

CALO tidak lagi bergantung pada Cloudflare untuk inference. Engine saat ini adalah **Magpie internal** (`http://magpie:3430`) di Docker network Coolify. Namun inference masih gagal karena **model_routes berisi alias lama/的格式 yang tidak dikenali Magpie**, dan有些 percobaan PUT tidak persisten karena adanya proses/consumer lain yang menimpa DB.

Semua komponen lain sehat: health 200, /v1/models 200, Midtrans checkoutUrl live, webhook SHA-512 terverifikasi, mw-identity RS256 terintegrasi.

---

## Issue 1 — Model routes tidak sinkron dengan engine Magpie

**Kondisi saat ini (GET `/api/admin/models`)**
- 8 model CALO semuanya `enabled=true`
- `primaryRoute` berubah-ubah tergantung percobaan terakhir:
  - Awal: `CALO/CALO3.2:1b` (alias OmniRoute lama)
  - Setelah PUT: `CALO/Qwen3.8-Flash-Next` (prefix `CALO/` ditambahkan entah oleh mana)
  - `test-write-check` (canary) **berhasil persisten**, membuktikan PUT bekerja

**Dampak**
- `POST /v1/chat/completions` → `error code: 502` (non-stream) / `Upstream error (404)` (stream)
- 404 = Magpie menerima nama model yang tidak dikenali (`CALO/Qwen3.8-Flash-Next` tidak ada)

**Akar masalah**
- `model_routes.primary_route` seharusnya berisi **nama model upstream apa adanya**, bukan diawali `CALO/`
- Contoh nilai yang pernah terbukti hidup: `Qwen/Qwen3.8-Flash-Next` (HTTP 200 pada 10:23 UTC)

**Perbaikan**
1. PUT ulang 8 route ke `Qwen/Qwen3.8-Flash-Next` **tanpa prefix `CALO/`**
2. Verifikasi dengan GET segera setelah PUT
3. Tes inference dengan API key
4. Jika GET masih menampilkan `CALO/Qwen...`, cari proses yang menimpa DB (lihat Issue 2)

---

## Issue 2 — Penimpaan nilai model_routes oleh servis/proses lain

**Kondisi**
- PUT kanary `test-write-check` persisten, tetapi PUT `Qwen/Qwen3.8-Flash-Next` berubah menjadi `CALO/Qwen3.8-Flash-Next` saat GET
- Beberapa deploy compose (OmniRoute ↔ Magpie) mengembalikan route ke nama lama

**Dampak**
- Konfigurasi model tidak deterministik
- Sulit membedakan bug kode vs bug deploy

**Akar masalah (diduga)**
- Ada proses bootstrap/seed di edge-api atau compose yang menulis `model_routes` saat startup (perlu grep untuk memastikan)
- Atau deploy origin pull dari git/commit lama mengembalikan DB volume ke snapshot

**Perbaikan**
1. Grep seluruh kode: `grep -rn "CALO/" apps/ packages/ --include=*.ts`
2. Tambahkan test: PUT → GET → nilai identik
3. Jika ada seeder, hapus/nonaktifkan seeder yang menimpa konfigurasi admin
4. Simpan konfigurasi final di `.env.example` / migration, bukan sebagai state manual

---

## Issue 3 — Engine health check salah arti di Magpie

**Kondisi**
- `/api/admin/engine/test` → `ok:false, statusCode:401`
- Magpie `/healthz` menolak bearer token (401), tetapi endpoint `/v1/models` menerima token (200)
- Kode `checkEngine` menganggap 401 = unhealthy

**Dampak**
- Dashboard health merah walaupun Magpie bisa melayani chat
- Alert webhook bisa false-positive

**Perbaikan**
- Ubah `checkEngine`: anggap sehat jika `/v1/models` 200 dan `/healthz` 401/404 (Magpie tidak butuh auth di healthz)
- Sudah ada logika 404-tolerant; tambahkan 401-tolerant
- Test: `checkEngine` dengan mock Magpie 401/404 tetap `ok:true`

---

## Issue 4 — `max_tokens < 16` ditolak AIHorde, CALO menerjemahkan ke 502

**Kondisi**
- Direct upstream dengan `max_tokens:10` → 400 "AI Horde refuses token limit below 16"
- CALO dengan `max_tokens:10` → 502 `error code: 502` (CF-style, bukan envelope CALO)

**Dampak**
- Developer melihat 502 generik, bukan pesan "min 16 tokens"

**Perbaikan**
- Clamp `max_tokens` minimum 16 di `openai.ts` sebelum preauth & engine call
- Atau kembalikan 400 dengan pesan jelas
- Tambahkan test untuk `max_tokens:10`

---

## Issue 5 — Non-stream chat mengembalikan `error code: 502` (CF-style), bukan envelope CALO

**Kondisi**
- Response header: `Server: cloudflare`, `Content-Type: text/plain`
- Body: `error code: 502`
- Stream mode menampilkan envelope CALO yang benar (`UPSTREAM_UNAVAILABLE`)

**Dampak**
- Klien tidak bisa parse error, tidak ada `requestId`

**Akar masalah (diduga)**
- Request non-stream melewati jalur yang menghasilkan 502 sebelum Fastify error handler (kemungkinan upstream/proxy gagal menulis response)
- Atau ada layer di luar CALO yang memotong response

**Perbaikan**
- Reproduksi di local dengan mock upstream 404
- Pastikan semua error lewat `HttpError` + Fastify error handler
- Jika bermuara di proxy, pastikan `onSend` tidak mengubah status 502

---

## Issue 6 — Duplicate env vars di Coolify (preview vs production)

**Kondisi**
- `list_env_keys` menunjukkan 18 key produksi + 18 key preview dengan nama sama
- Beberapa nilai kosong (`None`) di preview

**Dampak**
- Bisa membingungkan saat debug; deploy preview bisa pakai nilai kosong

**Perbaikan**
- Pastikan `is_preview=false` untuk semua kredensial produksi
- Hapus key preview yang tidak dipakai
- Dokumentasikan naming convention

---

## Issue 7 — Middleware/vendor-redaction mengubah URL checkout Midtrans

**Kondisi**
- Sebelum perbaikan: `checkoutUrl` jadi `"CALO"` karena `VENDOR_TEXT` regex `/https?:\/\/\S+/` mengganti semua URL
- Sudah diperbaiki di `server.ts`: khusus `checkoutUrl` dengan host `app.midtrans.com` / `app.sandbox.midtrans.com` dikecualikan

**Status**: DONE (PR #5 merged, production live)

---

## Issue 8 — mw-identity & tenant isolation belum dipakai UI

**Kondisi**
- `mw-identity` live, CALO verifikasi RS256 via JWKS, `tenant_id` tersimpan
- UI Studio masih pakai session CALO lokal; belum ada login OAuth2 PKCE

**Dampak**
- Multi-tenant belum terlihat di UX

**Perbaikan**
- Redirect login Studio ke `/oauth2/authorize` mw-identity dengan PKCE
- Simpan access token HttpOnly cookie
- Tampilkan tenant di header

---

## Prioritas eksekusi

| Prioritas | Issue | Alasan |
|-----------|-------|--------|
| P0 | Issue 1 + 2 | Inference mati; harus diperbaiki sebelum fitur lain |
| P1 | Issue 3 | Health dashboard misleading |
| P1 | Issue 5 | Error envelope tidak konsisten |
| P2 | Issue 4 | UX developer |
| P2 | Issue 6 | Hygiene konfigurasi |
| P3 | Issue 8 | Multi-tenant UX |

## Bukti pendukung

- `curl https://calo-api.e-isp.id/health` → `{"status":"ok"}`
- `curl .../v1/models` → 8 model CALO
- `GET /api/admin/models` → `primaryRoute` berubah-ubah
- POST chat non-stream → `error code: 502`, stream → `Upstream error (404)`
- `MIDTRANS_CLIENT_KEY`/`SERVER_KEY`/`SIGNATURE_SECRET_KEY` sudah terisi di Coolify
- `checkoutUrl` produksi → `https://app.midtrans.com/snap/v4/redirection/...`
- Webhook dengan signature salah → 400 `BILLING_WEBHOOK_INVALID`
- mw-identity JWKS → `https://identity.apps.e-isp.id/oauth2/jwks`
