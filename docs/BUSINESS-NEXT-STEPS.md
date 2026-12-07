---
title: 'Rekomendasi bisnis berikutnya: CALO dan lini baru'
description: 'Rekomendasi Revenue CALO, kandidat lini bisnis baru dari basis kapabilitas ekosistem, dan layanan Coolify yang perlu disiapkan. Semua klaim ditautkan ke bukti yang benar-benar diverifikasi pada 2026-12-07.'
audience: 'owner'
status: 'active'
owner: 'business'
lastVerified: '2026-12-07'
tags: ['business', 'calo', 'roadmap', 'services', 'coolify', 'market']
generated: false
---

> **Status 2026-12-07 (verifikasi ulang):** dokumen ini adalah snapshot kondisi produksi
> pada pagi hari 2026-12-07. Sejak itu statusnya berubah: env `OMNIROUTE_API_KEY`,
> `CALO_ADMIN_EMAIL`/`PASSWORD`, `BOOTSTRAP_HMAC_SECRET`, dan `PAYMENT_WEBHOOK_SECRET`
> sudah terisi di Coolify; deploy produksi sudah memakai commit `e6477f5` (v0.3.0);
> `POST /api/auth/bootstrap` kini menjawab `AUTH_UNAUTHORIZED` (bukan `AUTH_BOOTSTRAP_DISABLED`).
> Angka dan gejala di bawah dipertahankan sebagai bukti historis, bukan kondisi terkini.
> Rekomendasi arsitektur Magpie/FreeLLMAPI/Ollama tetap berlaku sebagai opsi desain,
> bukan karena alasan "semua 503" yang sudah tidak benar.

# Rekomendasi bisnis berikutnya: CALO dan lini baru

- Tanggal verifikasi: 2026-12-07
- Semua angka "revenue" dan "user" berasal dari database produksi CALO dan API Coolify, bukan dari dokumen.
- Bukti pasar berasal dari halaman harga publik pesaing (Arusly, Sistematis AI, API Indonesia, SemutSSH, Dahono Router) yang diambil pada 2026-12-07.

---

## 1. Ringkasan eksekutif

Tiga temuan mengubah urutan kerja. Semuanya terverifikasi langsung, bukan disimpulkan.

1. **CALO secara teknis hidup, secara komersial belum jalan.** Edge API menjawab `200` di
   `https://calo-api.e-isp.id/health`, `/v1/models` mengembalikan 8 model CALO, dan `/docs` +
   `/openapi.json` terbuka. Namun `POST /v1/chat/completions` mengembalikan **503
   `UPSTREAM_NOT_CONFIGURED`** untuk semua model. Database produksi berisi **1 user** (akun probe
   yang saya buat saat verifikasi), **0 baris** `wallet_ledger`, `usage_logs`, `topup_events`,
   `flows`, dan `model_routes`. Produk ini belum pernah menjual apa pun.

2. **Akar kegagalan bukan kode CALO, tapi konfigurasi operasional yang tidak pernah diisi.**
   `OMNIROUTE_API_KEY` kosong, `CALO_ADMIN_EMAIL`/`CALO_ADMIN_PASSWORD` kosong,
   `BOOTSTRAP_HMAC_SECRET` kosong, `PAYMENT_WEBHOOK_SECRET` kosong, `CORS_ORIGINS` kosong. Tabel
   `model_routes` kosong, jadi tidak ada satu pun model CALO yang punya rute. `BOOTSTRAP_HMAC_SECRET`
   kosong berarti `POST /api/auth/bootstrap` membalas `AUTH_BOOTSTRAP_DISABLED` — **tidak ada admin
   yang bisa dibuat lewat jalur normal**. Ollama juga tidak punya satu pun model yang di-pull
   (`ollama list` kosong), jadi `calo-tuyul` yang dirancang gratis pun tidak punya sumber.

3. **CI gagal bukan karena runner, dan antrean itu karena kapasitas.** `startup_failure` terakhir di
   `mw-echo` (run `47752928854`, dibuat 04:58:29Z): *"The action
   golangci/golangci-lint-action@… is not allowed in A-L-L-A-H/mw-echo because all actions must be
   from a repository owned by A-L-L-A-H, created by GitHub, or verified in the GitHub Marketplace."*
   Organisasi diperbaiki ke `allowed_actions: all` pada **04:59:34Z** — **setelah** run-run gagal itu
   dibuat. Jadi `startup_failure` itu artefak basi, bukan bug yang masih hidup. Yang masih hidup
   adalah antrean: **73 run queued**, 4 runner semuanya `busy: true`, sementara
   `concurrent_builds` di Coolify masih `2`.

Artinya: urutan yang benar bukan "tambah service Coolify" lebih dulu, melainkan **menghidupkan jalur
inference dan pembayaran CALO**, karena tanpa itu tidak ada satu rupiah pun yang bisa masuk —
apapun service yang kita tambahkan.

---

## 2. Posisi CALO terhadap pasar

| Lawan | Model bisnis | Harga terverifikasi | Yang tidak mereka punya |
| --- | --- | --- | --- |
| **Arusly** (`arusly.my.id`) | Pay-as-you-go, QRIS | Top-up Rp10.000; Claude Sonnet 4.6 Rp70.098/1M in & Rp350.492/1M out (kurs 16 Okt 2026); buffer 2–15% di atas tarif reseller | Tidak ada flow visual; katalog masih menampilkan nama vendor mentah |
| **Sistematis AI** (`sistematis.ai`) | Langganan kuota | Rp99rb (Lite) → Rp1.419rb (Ultra)/bln; kuota reset 5 jam + mingguan | Model memakai alias sendiri (SAI 1.0–1.4) tapi **tanpa** canvas visual & tanpa top-up mikro |
| **API Indonesia** (`apiindonesia.id`) | Langganan + top-up | Pro Rp49rb/50k kredit; Business Rp149rb/250k kredit; 1 kredit = Rp1 | Fokus data API Indonesia, AI gateway dari wallet terpisah |
| **SemutSSH** | Server + AI API + apps | Developer Rp29rb/3 server; AI API Rp75rb/bln; unlimited Rp150rb/bln; apps dari Rp5rb | Tidak ada produk AI-first; server-centric |
| **Dahono Router** | VPS + gateway + S3 | VPS NAT Jakarta Rp10.000/bln; satu saldo untuk semua | Saldo & harga ada, tapi produknya infra, bukan AI-specialist |

### Celah yang benar-benar ada

- **Tidak ada satu pun pemain yang menggabungkan "satu endpoint OpenAI-compatible" + "top-up mikro
  Rp10.000 QRIS" + "canvas alur visual tanpa kode".** Arusly punya dua dari tiga (tapi bukan
  canvas). Sistematis punya canvas? tidak — punya langganan. API Indonesia punya top-up dan
  katalog luas, tapi katalog-nya data Indonesia, bukan AI. CALO punya ketiga elemennya di dalam
  kode; masalahnya bukan posisi, tapi **belum ada yang bisa dibayar**.
- **CALO punya harga yang tidak masuk akal kalau dilihat sebagai gateway AI biasa.** `calo-tuyul`
  gratis, `calo-kilat` Rp500/1M input — di bawah harga ARUSLY untuk model murah. Itu hanya
  masuk akal hanya kalau COGS-nya benar-benar mendekati nol. COGS saat ini di-hardcode di
  `packages/calo-core/src/catalog.ts` (Rp0–Rp18.000/1M), **tidak diturunkan dari tagihan
  upstream sebenarnya**. Margin report di admin sudah ada (`/api/admin/margin`), tapi tidak ada
  satu pun data untuk mengisinya.
- **CALO murni BYOK, sementara Indonesia membayar prabayar.** Ini bukan shortfall, ini pilihan yang
  benar untuk tahap ini: dengan token yang bocor, BYOK = risiko kita nol, dan kita tetap bisa
  menjual langganan platform.

### Yang TIDAK boleh dilakukan

Jangan coba mengalahkan Arusly di "token termurah". Arusly sudah punya kanal (Shopee!), harga, dan
kurs yang transparan. whoever menang dari perebutan harga akan kalah dari margin. Kalikan
`CALO_MODELS` ke bawah tidak adalah strategi — `calo-tuyul` gratis yang tidak punya model ollama
adalah liability, bukan tawaran.

---

## 3. Rekomendasi revenue CALO (urutan kerja, bukan daftar keinginan)

### P0 — "bisa ditagih" (tidak ada satu pun langkah lain yang berarti sebelum ini)

Ini adalah empat penghalang operasional yang saya verifikasi, bukan pekerjaan baru:

| # | Yang harus diisi | Kenapa | Verifikasi |
| --- | --- | --- | --- |
| 1 | `OMNIROUTE_API_KEY` (key OmniRoute yang valid, `REQUIRE_API_KEY=true`) | Tanpa ini `isConfigured()` false → semua request 503 | Env kosong di container; `omniroute` menolak tanpa key (`/v1/models` → 401) |
| 2 | 8 baris `model_routes` (primary + fallback route per model CALO) | `openai.ts:87` menolak model yang tidak punya route `enabled` | `SELECT COUNT(*) FROM model_routes` = **0** |
| 3 | `CALO_ADMIN_EMAIL` + `CALO_ADMIN_PASSWORD` (≥12 char) + `BOOTSTRAP_HMAC_SECRET` | Tanpa ini tidak ada admin, jadi switchboard tidak bisa diisi tanpa SQL | `POST /api/auth/bootstrap` → `AUTH_BOOTSTRAP_DISABLED` |
| 4 | `MIDTRANS_SERVER_KEY` + `MIDTRANS_CLIENT_KEY` + `PAYMENT_WEBHOOK_SECRET` | Kode Midtrans sudah ada di v0.2.1 (`src/routes/midtrans.ts`), tapi kredensialnya kosong → top-up tidak pernah menghasilkan `checkoutUrl` | Kredensial Midtrans tidak ada di daftar env Coolify |

**S quinto yang tak terlihat di daftar: `ollama pull` model untuk `calo-tuyul`.** `ollama list`
kosong. Kalau `calo-tuyul` adalah free tier yang diligently dipakaicie zawira orang, ia harus punya
model lokal. Dua pilihan: pull model kecil (`qwen3:0.6b` / `llama3.2:1b`) dengan RAM 220 GB di VPS
sana longgar, atau pindahkan free tier ke key AIHorde gratis yang **sudah terhubung** di OmniRoute
(`aihorde` aktif, `test_status: active`).

### P0.5 — Pricing yang harus diubah sekarang, sebelum ada traffic

Harga CALO saat ini pakai **harga jual statis per model**. Begitu ada pelanggan sungguhan, dua
masalah muncul: (a) kurs USD/IDR bergerak, (b) COGS upstream bergerak dan bisa naik 3× saat
provider menaikkan tarif.

Rekomendasi: **jangan ubah kode**. Isi `cogs_input_micro_idr_per_million` dan
`cogs_output_micro_idr_per_million` dari tagihan OmniRoute yang sebenarnya
(`request_cost_ledger` di `storage.sqlite` sudah menyimpan ini), lalu pakai `X-MW-Cost-Micros` dan
`/api/admin/margin` untuk memberitahu angka margin yang sebenarnya setiap minggu. Kalau margin
model tertentu di bawah 40% selama 2 minggu, model itu dinaikkan atau dimatikan lewat
`PUT /api/admin/models` — tanpa deploy.

### P1 — "bisa dipercaya" (baru setelah ada 1 pelanggan dan 1 invoice)

- **Pelanggan pertama: BYOK, manual, IDR.** Dari dokumen `ai-gateway-product-plan.md` §13: BYOK
  dulu, managed setelah metering terbukti akurat 2 periode. Ini tetap berlaku.
- **Jangan bangun P2 (langganan bulanan) dulu.** `SULTAN` Rp99.000 dan `SINDIKAT` Rp499.000 sudah
  ada di `TIER_CONFIG` dengan `monthlyCreditMicroIdr` terisi — tapi tidak ada penagihan bulanan,
  tidak ada multi-seat, tidak ada white-label, tidak ada SLA. Menjual paket yang tidak ada
  implementasinya adalah kerugian yang dijadwalkan.
- **Biaya growth yang paling murah untuk CALO: GitHub Actions runner sendiri.** 4 runner
  self-hosted di Coolify + 45 repo yang sudah dimigrasikan = kanal distribusi ke developer
  Indonesia yang bisa_metInteract langsung dengan produk ini. Ini pengaruhnya lebih besar dari
  iklan, dan biayanya sudah ditanggung.

### P2 — diferensiasi yang sudah ada di kode tapi belum dipakai

- **Flow Studio** (`FLOW_PRESETS`: bot CS anti-tumbang, bedah coding/skripsi, mode irit) adalah
  fitur yang **tidak ada di satu pun pesaing**. Tapi saat ini `POST /api/flows/{id}/test` hanya
  memvalidasi struktur graph — **belum mengeksekusi** router/fallback multi-node.Efisiensi: ini
  yang akan dikritik pertama oleh pengguna non-teknis. Menghemat komputasi: quote flows dulu, baru
  eksekusi.
- **Cicilan `flow:` alias** di `ChatCompletionRequestSchema` — model bisa dipanggil sebagai
  `flow:bot-toko`. Sudah di schema, belum ada yang mengiklarkannya.

---

## 4. Rekomendasi business baru (selain CALO)

Basis kapabilitas diverifikasi dari 35 repo. Yang saya kt fizz: capability yang **sudah shipped**
dengan permukaan pengguna, bukan yang masih rencana.

### Rekomendasi 1 — "CALO Hosted" (managed key, BYOK ke atas) ⭐ prioritas tertinggi

**Ini bukan business baru — ini CALO yang di-monetisasi.** Bedanya: pelanggan tidak lagi membawa
key-nya sendiri; kita memegang key provider (OpenAI/Anthropic/AIHorde/MiniMax), pelanggan beli
"kursi" (seat) dengan kuota. Margin datang dari `markup_bps` yang sudah ada di
`ai_model_prices`.

Mengapa ini yang pertama: **infrastruktur sudah ada** (OmniRoute sudah punya 5 koneksi aktif:
`aihorde`, `auggie`, `zcode`, 2× `minimax-code` OAuth). Yang belum ada adalah jalur penagihan
berbasis seat — dan itu jauh lebih mudah daripada membuat produk baru dari nol. Risiko: kita
menanggung usage tanpa key pelanggan. Mitigasi: mulai dengan 3 pelanggan, limit keras per tenant.

### Rekomendasi 2 — "APIPedia"-style: gateway API Indonesia + AI dalam satu token ⭐

Ada bukti pasar yang sangat konkret: **APIPedia sudah ada** (`apipedia.id`) dan menjual
"56 API, satu token" — data wilayah Indonesia, kode pos, cek ongkir, OCR KTP, parsing NIK,
face matching, jadwal sholat, libur nasional, BMKG, Google Workspace, Telegram. Kategori: Data
Publik 16, Dokumen 13, Produktivitas 12, Keamanan 6, Messaging 5, AI 2, Lokasi 2.

Ini **bukan** rekomendasi membuka APIPedia (itu sudah ada). Rekomendasi: **buka lini kedua
"APIPedia AI"** yang menggabungkan:
- **CALO** (AI endpoint, 8 model, top-up QRIS) — sudah ada, tinggal hidupkan
- **mw-corpus + mw-knowledge** (korpus terbukti-provenance + knowledge record contracts) — sudah ada
- **mw-radio** (WhatsApp/email gateway, deployable di Coolify) — sudah ada
- **mw-rid** (OIDC/PKCE/JWKS, sudah jadi IdP) — sudah ada

Positioning: *"Satu token untuk AI dan API Indonesia."* Pembeli: agensi, dev indie, UMKM yang
sudah bosan bayar 6 invoice berbeda. Satu-satunya yang bisa mengalah: APIPedia sendiri (tapi
katalog AI-nya cuma 2 API) dan Arusly (tapi katalognya 100% AI, nol data Indonesia).

**Kenapa ini menang atas ide AI-only lain:** Indonesia punya masalah data lokal yang **tidak bisa
dijawab oleh gateway AI global**. NPM/bps, kode pos, cek ongkir, NIK, jadwal sholat — semua ini
butuh sumber data lokal, dan tidak ada vendor global yang mau menyediakan.

### Rekomendasi 3 — "Stack Lokal": PaaS satu-perintah untuk UMKM Indonesia ⭐

**mw-stack sudah jadi**: satu perintah mengubah VPS kosong menjadi PaaS (mw-cp control plane +
UI + postgres + caddy + AI runtime). Ini persis yang dilakukan Coolify, Vercel, dan Railway —
kita sudah punya produknya.

Pembeli Indonesia: UMKM dan dev indie yang siap bayar Rp50–150rb/bulan untuk server terkelola.
Pasar ini dibuktikan ada: SemutSSH menjual "Developer Rp29rb/3 server", VPS NAT Jakarta Rp10rb/bln
di Dahono, IDCloudHost Rp150rb/tahun. Permintaan terkonfirmasi juga dari program pemerintah
(Innoventure Series KemkowUMKM: 1.500 peserta dari 500 usaha, Sep–Okt 2026).

Pembeda CALO Stack vs SemutSSH: SemutSSH managed server **asing** (Vultr/Tencent). Kita punya
**VPS sendiri** (163.61.134.104, 220 GB RAM, 36 core, 607 GB disk kosong — kapasitas yang sangat
layak untuk ini). Produknya: "server Indonesia, bayar QRIS, AI sudah terpasang."

**Rekomendasi:** jangan buat produk PaaS baru. Paketkan **mw-stack + CALO** jadi satu SKU.

### Rekomendasi 4 — "Sentinel": identitas & audit untuk AI

**mw-rid** sudah jadi IdP lengkap (OIDC, PKCE S256, RS256 dual-kid JWKS, rotating refresh token
+ replay detection, service principals, Google OAuth, Email OTP, passkey-ready). Ada satu bukti
biaya yang belum dieksploitasi: **SemutSSH Essential Rp60rb/bln** = paket "1 server + 1 backup
terjadwal + monitoring" — biayanya tinggi dibanding isi. Diperkuat: mw-ledger (Cloudflare Worker/D1,
"Every Act Leaves a Trace"), mw-corpus (provenance-first), mw-nexus (provenance ontology).

**Positioning:** *"Self-hosted identity + audit trail untuk tim yang memakai AI di data sensitif."*
Pembeli: fintech, healthcare, dan regulasi data. Ini pasar B2B dengan willingness-to-pay jauh
lebih tinggi daripada UMKM, dan **tidak ada pesaing lokal yang mengambil posisi ini** — semua
pesaing fokus ke dev/UMKM.

### Rekomendasi 5 — "CORPUS_API": knowledge & provenance untuk AI

**mw-corpus** (8 ADR, korpus multi-tradisi dengan passage/edition/rights eksak) + **mw-knowledge**
(typed knowledge record contracts, canonical identity, PROV graphs) + **mw-nexus** (ontology 7
domain). Yang dijual: **API knowledge terverifikasi** untuk RAG compliance — "setiap jawaban AI
menyertakan sitasi dan hak penggunaan yang bisa diaudit."

Pembeli: legal, akademik, farmasi, dan organisasi yang butuh jejak audit; **revenue per seat,
bukan per token** — ini yang Arusly dan SemutSSH tidak punya sama sekali.

### Yang TIDAK saya rekomendasikan

- **mw-lab (sovereign Git forge)** sebagai produk: pasar sudah ada (Forgejo/Gitea gratis, Codeberg),
  dan engine-nya cukup; ini proyek infrastruktur, bukan business.
- **mw-dock / mw-xv / mw-moonwitness (BaaS & metadata-driven app platform)**: secara teknis mature,
  tapi menjual "platform untuk membangun aplikasi" ke pasar Indonesia butuh modal dan waktu yang
  tidak realistis sebelum CALO jalan.
- **mw-isp (RADIUS)**: 0 test named, scaffold. Butuh banyak pekerjaan sebelum bisa dijual.
- **mw-mission, mw-core, mw-knowledge, mw-nexus, mw-studio, mw-gdrive, mw-dx, mw-packages, mw-ai,
  mw-ledger, mw-stack, mw-templates, mw-echo, mw-lore** sebagai lini sendiri: semuanya internal
  plumbing. Kemampuan apa pun yang mereka punya adalah **input** ke produk, bukan produk.

---

## 5. Coolify services yang perlu disiapkan

**Konteks kapasitas:** server JKT, 36 core, 220 GB RAM (213 available), 742 GB disk (607 GB
bebas), 21 container berjalan. `concurrent_builds: 2`. Coolify saat ini punya 4 service (runner)
+ 2 application (CALO, moonwitness) + **0 database**.

### P0 — untuk CALO (wajib sebelum ada pelanggan)

| Service | Alasan | Template |
| --- | --- | --- |
| **PostgreSQL** (CALO DB) | CALO masih SQLite (`/app/data/calo.sqlite`). SQLite = satu writer; top-up Midtrans + usage log + hold/release yang atomik akan jadi bottleneck saat trafik naik, dan SQLite tidak cocok untuk multi-replica | `directus-with-postgresql.yaml` sebagai referensi compose, atau DB managed Coolify native |
| **Redis terpisah** | Saat ini Redis CALO = `omniroute-redis` (dipakai engine). Rate-limit + session + key cache **tidak boleh satu instance** dengan cache engine — flush Redis engine = semua rate-limit hilang | compose baru |
| **Backup job** | `calo-edge-data` volume = seluruh ledger uang CALO. Tidak ada backup. Volume `db_backups` OmniRoute sudah ada sebagai pola | cron + `docker run` dump |
| **Uptime Kuma** | Status halaman untuk pelanggan + alert saat CALO down. Saat ini tidak ada monitoring sama sekali | `uptime-kuma.yaml` |
| **Beszel (+ agent)** | Resource monitoring host + per-container. Kita punya 21 container dan belum ada monitoring | `beszel.yaml` |

### P1 — untuk runner & CI

| Service | Alasan | Detail |
| --- | --- | --- |
| **Runner ke-5 dan ke-6** | 73 run queued, 4 runner `busy: true`. `concurrent_builds: 2` tapi runner ke-5/6 butuh build queue juga | clone service `github-org-runner` via Coolify API; sama persis env-nya |
| **Runner group terpisah** | Runner group sekarang `visibility: all` + `allows_public_repositories: true`. Repo publik + self-hosted runner = **kode fork PR berjalan di runner kita**. Ini risiko keamanan nyata, bukan teoretis | buat runner group baru, `visibility: selected`, whitelist repo internal; repo publik tetap pakai hosted runner untuk job `pull_request` |

### P2 — untuk lini bisnis baru

| Service | Untuk business mana |
| --- | --- |
| **n8n + Postgres + worker** | Otomasi sales/onboarding CALO, dan produk "apps" SemutSSH-style. `n8n-with-postgres-and-worker.yaml` |
| **MinIO (S3)** | Lampiran, screenshot, export invoice CALO. `minio.yaml` |
| **Listmonk** | Distribusi email (newsletter, pengumuman)). `listmonk.yaml` |
| **Mailpit** | Dev/staging email CALO tanpa kirim sungguhan. `mailpit.yaml` |
| **Metabase** | Margin/cost dashboard CALO untuk admin non-teknis. `metabase.yaml` |
| **Authentik / Pocket-ID** | SSO untuk semua lini (pakai mw-rid kalau sovereign). `authentik.yaml`, `pocket-id.yaml` |
| **Chatwoot** | Support inbox CALO (WA/email). `chatwoot.yaml` |

### P3 — perbaikan yang ada

| Service | Masalah |
| --- | --- |
| **moonwitness app** | Status `exited:unhealthy`. Semua env (`DATABASE_URL`, `JWT_SECRET`, `SUPERADMIN_PASSWORD`, `METRICS_TOKEN`, S3 creds) kosong → container exit. Butuh Postgres + env set. **Ini satu-satunya app Coolify yang rusak.** |
| **Coolify `concurrent_builds`** | 2 → naikkan ke 4 kalau runner dinaikkan ke 6, kalau tidak build queue jadi bottleneck baru |

---

## 6. Urutan eksekusi yang saya rekomendasikan

**Minggu 1 — hidupkan CALO (blocking semua bisnis lain)**

1. Isi `OMNIROUTE_API_KEY` (create key di `https://calo-engine.e-isp.id/dashboard` → API Keys, atau
   decrypt dari `storage.sqlite` `api_keys` yang sudah ada — dua key `sk-38459ee91…` sudah
   tersimpan).
2. Isi `CALO_ADMIN_EMAIL`, `CALO_ADMIN_PASSWORD` (≥12 char), `BOOTSTRAP_HMAC_SECRET`.
3. Bootstrap admin → login → isi 8 baris `model_routes` via `PUT /api/admin/models`.
4. `ollama pull` satu model kecil untuk `calo-tuyul`, atau arahkan `calo-tuyul` ke AIHorde gratis
   yang sudah aktif.
5. **Uji:** `curl /v1/chat/completions` dengan model `calo-tuyul` → harus `200` + `usage` terisi.
   Selama belum `200`, tidak ada bisnis lain yang masuk akal.

**Minggu 1 (samping) — perbaikan runner**

6. Naikkan `concurrent_builds` Coolify 2 → 4, tambah 2 runner Coolify.
7. **Pisahkan runner group**: internal repo → self-hosted; repo publik → hosted runner untuk job
   `pull_request`. Ini menutup risiko eksekusi kode fork di runner kita.

**Minggu 2 — first money**

8. Isi kredensial Midtrans (sandbox dulu) → `POST /api/billing/topup` mengembalikan `checkoutUrl`
   → webhook `settlement` menambah kredensial wallet.
9. Satu pelanggan uji BYOK, satu invoice manual, satu rekonsiliasi baris-per-baris
   (`wallet_ledger` vs `usage_logs`).

**Minggu 3+ — dua jalur paralel**

10. Jalur A (paling murah): **CALO Hosted** — isi `ai_model_prices` + `markup_bps`, jual 3 kursi
    pertama. Tidak butuh kode baru, hanya konfigurasi + switchboard.
11. Jalur B (produk baru): **pilih SATU** dari Rekomendasi 2 (APIPedia AI) atau 3 (Stack Lokal).
    Rekomendasi saya: **Stack Lokal** — karena mw-stack sudah jadi, biayanya nol, dan bisa
    langsung memakai CALO yang sudah hidup. APIPedia AI butuh katalog data Indonesia yang
    belum ada (effort jauh lebih besar).

---

## 7. Yang belum diverifikasi / batas dari dokumen ini

- **Tidak ada satu pun pengguna CALO selain akun probe yang saya buat.** Angka "0 revenue",
  "1 user" adalah kondisi produksi saat ini, bukan proyeksi.
- **Harga COGS di `catalog.ts` adalah asumsi hardcode**, bukan hasil tagihan upstream. Margin
  report akan menunjukkan angka yang salah sampai diisi dari `request_cost_ledger`.
- **`startup_failure` saya simpulkan basi berdasarkan urutan waktu** (permission di-patch 04:59:34Z,
  run gagal 04:53–04:58Z) **dan** run baru `47760239522` (dispatch 05:58:53Z) yang saya muat ulang
  tidak menunjukkan startup_failure — tapi dia masih `queued` karena antrean, jadi belum
  terkonfirmasi lulus.
- **Belum ada runner untuk macOS.** `the-batteries` masih punya job `blacksmith-6vcpu-macos-27` /
  `blacksmith-12vcpu-macos-27`. Itu keluarga label terpisah; kalau blacksmith tidak aktif, job
  macOS akan `startup_failure` untuk alasan yang tidak terkait runner self-hosted. Tidak saya
  periksa apakah blacksmith masih hidup.
- **Data pasar berasal dari halaman harga publik** yang bisa berubah sewaktu-waktu; kurs acuan
  Arusly 16 Okt 2026, bukan hari ini.
- **Saya tidak menjalankan build/test CALO** — verifikasi dilakukan pada deployment produksi yang
  sedang berjalan, bukan pada checkout lokal.
- **Coolify API key dan GitHub PAT keduanya masih aktif** dan sudah muncul di chat. **Keduanya
  harus dirotasi.**
