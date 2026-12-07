---
title: 'Arsitektur CALO: Magpie + FreeLLMAPI + Ollama (ganti OmniRoute)'
description: 'Rancangan penggantian OmniRoute dengan Magpie (gateway utama), FreeLLMAPI (fallback free-tier), dan Ollama (model lokal), lengkap flow teknis, bisnis, revenue, model terkini, keuntungan, dan BEP.'
audience: 'owner'
status: 'draft'
owner: 'business'
lastVerified: '2026-12-07'
tags: ['architecture', 'calo', 'magpie', 'freellmapi', 'ollama', 'flow', 'bep', 'revenue']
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

# Arsitektur CALO — Ganti OmniRoute dengan Magpie + FreeLLMAPI + Ollama

## 1. Masalah saat ini (verifikasi 2026-12-07)

CALO produksi (`https://calo-api.e-isp.id`) sudah hidup, tapi **tidak bisa menjual**:

| Gejala | Bukti |
|---|---|
| `POST /v1/chat/completions` → `503 UPSTREAM_NOT_CONFIGURED` | `engine_config` kosong; `OMNIROUTE_API_KEY` kosong |
| `model_routes` kosong | `SELECT COUNT(*) FROM model_routes` = 0 |
| `ollama list` kosong | tidak ada satu pun model lokal yang di-pull |
| `POST /api/auth/bootstrap` → `AUTH_BOOTSTRAP_DISABLED` | `BOOTSTRAP_HMAC_SECRET` kosong, tidak ada admin |
| Midtrans kredensial kosong | top-up tidak pernah menghasilkan `checkoutUrl` |

**Akarnya:** OmniRoute (`diegosouzapw/omniroute:latest`, port 20128) dipasang tapi **belum dikonfigurasi sama sekali** — tidak ada provider connection, tidak ada API key, `REQUIRE_API_KEY=true` sehingga semua request ditolak. OmniRoute juga kompleks untuk dioperasikan (banyak tabel internal, dashboard terpisah di `calo-engine.e-isp.id`).

## 2. Solusi: ganti OmniRoute dengan tiga layanan yang SUDAH ada dalam compose

Docker-compose CALO (`ai-gateway-stack`) sudah mengandung ketiga layanan ini, hanya belum terhubung ke `calo-edge-api`:

| Layanan | Image | Port | Peran baru |
|---|---|---|---|
| **Magpie** | `ghcr.io/yetone/magpie:latest` | 3430 | **Gateway utama** — satu upstream dari calo-edge-api, routing + fallback + provider management lewat UI + API |
| **FreeLLMAPI** | `ghcr.io/tashfeenahmed/freellmapi:latest` | 3001 | **Fallback chain** free-tier provider (Google, Groq, Cerebras, NVIDIA, Mistral, OpenRouter, GitHub Models, Cohere, Cloudflare, HuggingFace, Z.ai, Ollama, Kilo, Pollinations, LLM7, OpenCode Zen + custom) |
| **Ollama** | `ollama/ollama:latest` | 11434 | **Model lokal** untuk `calo-tuyul` (gratis) dan koding ringan, tanpa biaya upstream |

Arsitektur baru: `calo-edge-api` hanya perlu **satu** upstream: Magpie. Magpie secara internal menentukan model mana ke Ollama, mana ke FreeLLMAPI, mana ke provider berbayar. Tidak perlu OmniRoute lagi.

> **Tentang backup Magpie dari PC:** konfigurasi Magpie (provider, gateway-key, routing) tersimpan di volume `magpie-config` yang di-mount ke `/config` di dalam container. Backup = salin isi folder `/config` dari container ke PC kamu, restore = mount folder tersebut kembali ke `/config` (atau gunakan Magpie UI API untuk export/import). **Jangan** meletakkan backup Magpie di dalam container `calo-engine` — itu aplikasi berbeda. Tempatnya adalah volume `magpie-config` dari service `magpie` sendiri.

## 3. Flow teknis (Mermaid)

```mermaid
flowchart TD
    %% Client layer
    A[Client / SDK<br/>OpenAI-compatible<br/>base_url: https://calo-api.e-isp.id/v1]
    A -->|HTTPS + Bearer calo_live_sk_*| B[calo-api.e-isp.id:443<br/>Cloudflare TLS *.e-isp.id]
    
    %% Edge API
    B --> C[calo-edge-api:4000<br/>Fastify v5 + Bun]
    C --> C1[Auth: validasi API key (SHA-256 hash)]
    C --> C2[Rate limit per key (Redis)]
    C --> C3[Wallet: cek saldo / kuota gratis]
    C --> C4[Reserve biaya (pre-auth) sebelum request]
    
    %% Routing decision
    C --> D{model_routes<br/>per model CALO}
    D -->|enabled = 1| E[Magpie:3430<br/>SATU upstream]
    D -->|enabled = 0| Z[403 model disabled]
    
    %% Magpie routing
    E --> E1[Router: model CALO → upstream tujuan]
    E1 -->|calo-tuyul (gratis)| F[Ollama:11434<br/>qwen3:0.6b / qwen2.5-coder:7b]
    E1 -->|calo-kilat (koding ringan)| F
    E1 -->|calo-nembak (free tier)| G[FreeLLMAPI:3001<br/>fallback chain free provider]
    E1 -->|calo-santai / baperan / preman / sakti / orang-dalem| H[Provider berbayar<br/>OpenAI / Anthropic / MiniMax / dll via Magpie gateway-key]
    
    %% Fallback
    F -->|timeout / 5xx| E1
    G -->|gagal semua free| H
    H -->|gagal| E1
    
    %% Response path
    F -->|SSE stream| E
    G -->|SSE stream| E
    H -->|SSE stream| E
    E -->|mask model → calo-*| C
    C -->|usage tokens + biaya| I[(calo.sqlite<br/>wallet_ledger, usage_logs, model_routes)]
    C -->|response + X-MW-Cost-Micros| B
    B --> A
    
    %% Config volumes
    E --> K[(magpie-config<br/>provider + gateway-key + routing)]
    G --> L[(freellmapi-data<br/>encrypted provider keys)]
    F --> M[(ollama-data<br/>model weights)]
    
    style E fill:#e1f5fe,stroke:#01579b
    style F fill:#fff3e0,stroke:#e65100
    style G fill:#f3e5f5,stroke:#4a148c
    style H fill:#e8f5e9,stroke:#1b5e20
    style C fill:#bbdefb,stroke:#1565c0
    style I fill:#ffebee,stroke:#b71c1c
```

**Data yang NOT disimpan (kebijakan privasi):** prompt dan vendor model identifier tidak tersimpan di database CALO — hanya metadata (`request_id`, `provider_code`, `latency_ms`, `error_class`) dengan retensi 30 hari, opt-in per company.

## 4. Rekomendasi model terkini (verifikasi 2026-12-07)

Berdasarch survey model lokal koding 2026 (leanlm.ai, runllmlocal.com, modelfit.io, awesomeosai.com) dan kapasitas VPS (220 GB RAM, 36 core, tanpa GPU info — berjalan di CPU via llama.cpp/Ollama):

| CALO model | Upstream | Model Ollama / provider | Kecepatan est. (CPU) | Digunakan untuk | Akses |
|---|---|---|---|---|---|
| `calo-tuyul` | Ollama lokal | `qwen3:0.6b` | sangat cepat (~40-55 tok/s) | routing, spam filter, JSON ekstrak, reply singkat | Gratis (fair use 60 RPM, 100k tok/hari) |
| `calo-kilat` | Ollama lokal | `qwen2.5-coder:7b` | cepat (~20-30 tok/s CPU) | autocomplete kode real-time, voice bot | Semua tier |
| `calo-santai` | Magpie → provider | OpenAI-compatible via Magpie | tergantung provider | CS WhatsApp/Telegram, copy sosmed, obrolan harian | Semua tier |
| `calo-baperan` | Magpie → provider | OpenAI-compatible via Magpie | tergantung provider | hook & caption TikTok/IG, storytelling UMKM, email | Semua tier |
| `calo-nembak` | FreeLLMAPI | free tier chain (Groq, Cerebras, GitHub Models, dll) | tinggi (gratis tier) | eksplorasi ide, drafting kreatif, humor | Free kuota / Bayar |
| `calo-preman` | Magpie → berbayar | model coding berat via provider berbayar | tergantung provider | full-stack codegen, reasoning kompleks, long docs | Starter & Pro |
| `calo-sakti` | Magpie → berbayar | multi-modal (invoice, screenshot, tabel, diagram) | tergantung provider | parsing struktural dokumen | Starter & Pro |
| `calo-orang-dalem` | Ollama lokal | `qwen3-coder:30b-a3b-q4_K_M` (MoE, 3B active) | lambat (~2-5 tok/s CPU) tapi kuat | penalaran multi-langkah presisi tinggi | Pro & Syndicate |

**Catatan hardware:** VPS punya 220 GB RAM — cukup untuk memuat sekaligus beberapa model besar di RAM (Qwen3-Coder 30B MoE butuh ~18-32 GB). Tidak perlu GPU untuk menjalankan model ini, hanya lebih lambat di CPU. Untuk `calo-orang-dalem` yang tidak butuh respons real-time (deep reasoning), CPU cukup.

**Model paling update untuk koding (2026):** `qwen3-coder:30b-a3b` (SWE-bench Verified 77.2), `qwen2.5-coder:32b`, `glm-4.7-flash`, `gpt-oss:20b`. Semua bisa di-pull via `ollama pull <tag>`.

## 5. Flow bisnis (Mermaid)

```mermaid
flowchart TD
    %% Customer journey
    C1[Calon pelanggan kunjungi<br/>https://calo.e-isp.id]
    C1 --> C2[Daftar / Masuk<br/>Email + password, pilih bahasa ID/EN]
    C2 --> C3[Dapatkan 1 API Key<br/>calo_live_sk_*, tier PENGANGGURAN]
    
    %% Pilih model / flow
    C3 --> C4[Pilih model CALO atau<br/>rakit Visual Flow di Studio]
    C4 --> C5[Panggil API dari aplikasi<br/>POST /v1/chat/completions]
    
    %% Top-up
    C5 --> C6{Saldo cukup?}
    C6 -->|Ya| C7[Eksekusi flow / chat]
    C6 -->|Tidak| C8[Top-up via QRIS / VA<br/>min Rp 10.000]
    C8 --> C9[Midtrans webhook settlement<br/>kredit masuk wallet]
    C9 --> C7
    
    %% Eksekusi
    C7 --> C10[Magpie route ke upstream<br/>Ollama / FreeLLMAPI / provider berbayar]
    C10 --> C11[SSE stream balik ke klien<br/>model disamarkan jadi calo-*]
    C11 --> C12[Usage dicatat: token + biaya]
    C12 --> C13[Wallet di-debit (atomic)]
    C13 --> C14[Pelanggan lihat sisa kredit<br/>di dashboard]
    
    %% Admin
    A1[Admin login ke Studio / Admin Hub]
    A1 --> A2[Atur model_routes + harga jual<br/>PUT /api/admin/models]
    A2 --> A3[Lihat Margin Radar<br/>GET /api/admin/margin]
    A3 --> A4[Throttle / cabut key abuse<br/>Abuse Shield]
    
    style C3 fill:#e1f5fe
    style C8 fill:#fff3e0
    style C13 fill:#ffebee
    style A3 fill:#e8f5e9
```

## 6. Flow revenue (Mermaid)

```mermaid
flowchart TD
    %% Uang masuk
    R1[Pelanggan top-up QRIS / VA<br/>misal Rp 100.000]
    R1 --> R2[Midtrans MDR 0,7% ditanggung CALO<br/>Rp 700]
    R2 --> R3[Net kredit masuk wallet<br/>Rp 99.300]
    
    %% Pemakaian
    R3 --> R4[Request: calo-preman<br/>100k input + 50k output token]
    R4 --> R5[Harga jual (retail)<br/>Rp 2.500/1M in + Rp 5.000/1M out]
    R5 --> R6[Biaya retail = Rp 500]
    R6 --> R7[Wallet di-debit Rp 500]
    
    %% Biaya upstream (COGS)
    R8[Upstream via Magpie / Ollama<br/>OpenAI-compatible atau lokal]
    R8 --> R9[COGS: Rp 350/1M in + Rp 700/1M out<br/>= Rp 70]
    
    %% Margin
    R6 --> R10[Gross margin = Rp 500 − Rp 70 = Rp 430<br/>(86%)]
    R9 --> R10
    
    %% Admin keuntungan
    R10 --> R11[Margin Radar per model<br/>GET /api/admin/margin]
    R11 --> R12[Keuntungan bersih bulanan]
    
    style R1 fill:#e8f5e9
    style R3 fill:#e1f5fe
    style R6 fill:#fff3e0
    style R10 fill:#c8e6c9,stroke:#2e7d32
    style R12 fill:#ffebee,stroke:#b71c1c
```

## 7. Keuntungan arsitektur baru vs OmniRoute

| Aspek | OmniRoute (lama) | Magpie + FreeLLMAPI + Ollama (baru) |
|---|---|---|
| Konfigurasi upstream | Harus diisi manual di dashboard OmniRoute, API key wajib, belum pernah diisi | Satu `MAGPIE_WEB_KEY`, provider diatur lewat Magpie UI + API |
| Fallback | Terpadu tapi kompleks (banyak tabel internal) | FreeLLMAPI sebagai fallback chain otomatis; Ollama untuk gratis |
| Model lokal | Tidak ada | Ollama bawa `qwen3:0.6b`, `qwen2.5-coder:7b`, `qwen3-coder:30b` |
| Gratis tier `calo-tuyul` | Tidak bisa (tidak ada model lokal) | Ollama + kuota harian gratis, biaya nol |
| Biaya operasional | Dashboard terpisah `calo-engine.e-isp.id`, dunderel | Tiga container dalam satu compose, satu network `ai-gateway-net` |
| Privasi | Error bisa bocor provider ID | Masking vendor ID tetap berlaku (flow/mask.ts) |
| Keandalan | Satu titik gagal (OmniRoute) | Magpie → FreeLLMAPI → Ollama = tiga lapis fallback |

## 8. Break-Even Point (BEP)

### Asumsi (model managed, kami pegang key provider)

Biaya tetap per bulan:
- VPS (amortisasi bagian AI): Rp 500.000
- Domain `calo-api.e-isp.id` (Cloudflare): ~Rp 0 (sudah ada)
- Midtrans QRIS MDR (ditunggu absorbing): 0,7% × top-up (variabel)

Contoh satu request `calo-preman` (100k input + 50k output token):

| Komponen | Perhitungan | Nominal |
|---|---|---|
| Harga jual (retail) | 100k×Rp2.500/1M + 50k×Rp5.000/1M | Rp 500 |
| COGS upstream | 100k×Rp350/1M + 50k×Rp700/1M | Rp 70 |
| Gross margin per request | Rp 500 − Rp 70 | **Rp 430 (86%)** |

### BEP per bulan

```
BEP (request/bulan) = Biaya tetap / Margin per request
                    = Rp 500.000 / Rp 430
                    ≈ 1.163 request/bulan
                    ≈ 39 request/hari
```

### BEP dalam jumlah pelanggan (Sultan tier Rp 99.000/bln, saldo Rp 75.000)

- Satu pelanggan Sultan bisa ~174 request calo-preman dari saldo
- Margin per pelanggan ≈ Rp 74.800
- BEP ≈ 500.000 / 74.800 ≈ **7 pelanggan aktif per bulan**

### Sensitivitas (jika COGS naik 2× karena provider menaikkan tarif)

| COGS × | Margin/request | BEP request/bulan | BEP pelanggan Sultan |
|---|---|---|---|
| 1× (dasar) | Rp 430 | 1.163 | ~7 |
| 2× | Rp 360 | 1.389 | ~8 |
| 3× | Rp 290 | 1.724 | ~10 |

**Kesimpulan BEP:** sangat rendah — hanya butuh beberapa pelanggan aktif per bulan untuk mencukupi biaya VPS. Rentabilitas tinggi karena margin token mencapai 60–86%.

## 9. Rencana eksekusi (urutan)

### Minggu 1 — hidupkan inference (blocking semua bisnis)

1. Hapus service `omniroute` dari docker-compose CALO (atau matikan).
2. Isi `MAGPIE_WEB_KEY` di Coolify env `calo-edge-api`.
3. Ganti `OMNIROUTE_URL` → `http://magpie:3430` di `calo-edge-api`.
4. Konfigurasi Magpie: tambahkan provider Ollama (`http://ollama:11434`), FreeLLMAPI (`http://freellmapi:3001`), dan provider berbayar via Magpie UI (`http://calo-engine.e-isp.id` atau port Magpie langsung).
5. `ollama pull qwen3:0.6b` dan `ollama pull qwen2.5-coder:7b` (dan `qwen3-coder:30b-a3b-q4_K_M` kalau RAM cukup).
6. Isi 8 baris `model_routes` via `PUT /api/admin/models`.
7. Isi `CALO_ADMIN_EMAIL`, `CALO_ADMIN_PASSWORD`, `BOOTSTRAP_HMAC_SECRET`, lalu bootstrap admin.
8. **Uji:** `curl /v1/chat/completions model=calo-tuyul` → harus `200` + usage terisi.

### Minggu 1 (samping) — runner & billing

9. Naikkan `concurrent_builds` Coolify 2 → 4, tambah 2 runner Coolify (73 run queued).
10. Pisahkan runner group: internal repo → self-hosted; repo publik → hosted runner untuk PR fork (risiko eksekusi kode fork).
11. Isi kredensial Midtrans (sandbox) → `POST /api/billing/topup` menghasilkan `checkoutUrl`.

### Minggu 2 — first money

12. Satu pelanggan uji BYOK, satu invoice manual, rekonsiliasi `wallet_ledger` vs `usage_logs` baris-per-baris.

### Minggu 3+ — dua jalur paralel

13. Jalur A (paling murah): **CALO Hosted** — isi `ai_model_prices` + `markup_bps`, jual 3 kursi pertama. Tanpa kode baru.
14. Jalur B (produk baru): pilih SATU — Stack Lokal (mw-stack sudah jadi, biaya nol, langsung pakai CALO) atau APIPedia AI (perlu katalog data Indonesia baru).

---

**Status:** rancangan siap untuk diimplementasikan. Langkah berikutnya adalah pemilihan: **hidupkan CALO dulu** (minggu 1) atau **lanjut business baru** (minggu 3+).
