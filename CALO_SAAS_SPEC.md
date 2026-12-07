# CALO (`calo.e-isp.id`) — SAAS ARCHITECTURE & PRODUCT SPECIFICATION
**High-Performance AI Broker, Bilingual Visual Flow Gateway & OpenAI-Compatible Edge**
*Author: The Batteries (T01 Human Experience · T04 Product Innovation · T05 Systems · T09 Economics) · Target: Indonesia & Global*

---

## 1. EXECUTIVE OVERVIEW, BENCHMARKING & DOMAIN TOPOLOGY

### 1.1 Inspirasi & Benchmark Global vs Celahnya
Kami memetakan gateway AI ternama di dunia dan mengidentifikasi celah yang tidak disentuh untuk pasar Indonesia maupun developer global yang ingin serba cepat:
1. **NVIDIA NIM (`build.nvidia.com`):** Performa tinggi, tetapi berorientasi enterprise korporat, setup rumit untuk orang awam, dan penuh birokrasi akun bisnis.
2. **DeepInfra:** Cost-leader dengan inferensi kencang, tetapi dashboard teknis kaku, tidak punya flow visual, dan pembayaran mengandalkan kartu kredit internasional.
3. **OpenRouter:** Pilihan masif, tetapi membanjiri pengguna dengan ratusan identifier teknis vendor yang bikin orang awam bingung memilih varian model dan gagal total memberi pengalaman visual.
4. **Portkey / Helicone:** Kuat di observability enterprise, tetapi mahal dan bukan gateway plug-and-play siap top-up untuk kreator maupun UMKM.
5. **Dify / Langflow:** Visual builder lengkap, tetapi berat untuk sekadar OpenAI-compatible API gateway berlatensi rendah.

### 1.2 Solusi CALO: "Street Simplicity on Top, Military Speed Underneath"
CALO membalik paradigma:
- **Di Depan (`https://calo.e-isp.id` — Web Portal, Studio & Admin Hub):** Sederhana, grunge, lucu, dwibahasa (ID/EN), top-up mulai **Rp 10.000 via QRIS** (atau GoPay/DANA/OVO/ShopeePay/VA), lengkap dengan **Visual Flow Canvas** drag-and-drop yang mudah dipahami siapa saja.
- **Di Tengah (Katalog Model Native CALO):** Pengguna **tidak pernah melihat nama/slug model vendor eksternal**. Mereka hanya memilih armada **CALO Native Fleet** berdasarkan karakter kerja, kecepatan, dan biaya.
- **Di Belakang (`https://calo-api.e-isp.id/v1` → OmniRoute Cluster):** High-Performance **Fastify v5 + TypeBox OpenAPI Edge Facade** (Bun runtime, overhead <10ms) di depan **OmniRoute (`:20128`)** + **Redis (`:6379`)** + pool upstream internal terisolasi (`magpie:3430`, `freellmapi:3001`, `ollama:11434`). Total routing overhead **< 15ms**.

```text
               [ CLIENT APPS & SDKs ]
     (Websites, WA Bots, Cursor, Python, Node, Curl)
                          │
                          ▼ (HTTPS / SSE · 1-level TLS *.e-isp.id)
     ┌────────────────────────────────────────────────┐
     │     CALO OPENAPI EDGE FACADE (apps/edge-api)   │
     │   https://calo-api.e-isp.id (Port 4000)        │
     │   Fastify v5 + TypeBox + Bun (<10ms overhead)  │
     │  - Auth (`calo_live_sk_*` SHA-256 + Redis cache)│
     │  - Rate Limit (Token Bucket) & IDR Ledger Debit│
     │  - Visual Flow DAG Evaluator & Alias Masking   │
     │  - OpenAPI 3.1 Spec (/openapi.json & /docs)    │
     └───────────────────────┬────────────────────────┘
                             │ (Internal Docker Net `ai-gateway-net`)
                             ▼
     ┌────────────────────────────────────────────────┐
     │   OMNIROUTE ENGINE (https://calo-engine.e-isp.id)│
     │     http://omniroute:20128  +  Redis (:6379)   │
     └───────┬───────────────────────┬────────────────┘
             │                       │
             ▼                       ▼                       ▼
     ┌──────────────┐        ┌───────────────┐       ┌───────────────┐
     │   MAGPIE     │        │  FREELLMAPI   │       │    OLLAMA     │
     │http://magpie │        │http://free... │       │http://ollama  │
     │    :3430     │        │     :3001     │       │    :11434     │
     └──────────────┘        └───────────────┘       └───────────────┘

     ┌────────────────────────────────────────────────┐
     │    CALO STUDIO & ADMIN HUB (apps/studio-web)   │
     │        https://calo.e-isp.id (Port 80)         │
     │   Vite + React 19 + Tailwind v4 + ReactFlow    │
     │   - Customer Onboarding, Keys, QRIS Top-Up     │
     │   - Interactive Visual Flow Canvas (DAG)       │
     │   - Admin Margin Radar, Switchboard & Bans     │
     └───────────────────────┬────────────────────────┘
                             │ (REST / SSE via https://calo-api.e-isp.id/api/*)
                             ▼
                     [ edge-api :4000 ]
```

### 1.3 Topologi Domain & Batas SSL Cloudflare (`*.e-isp.id`) — TERVERIFIKASI LIVE
Pengujian TLS langsung terhadap wildcard DNS `*.e-isp.id` pada server Coolify (`163.61.134.104`) membuktikan bahwa **Cloudflare Universal SSL hanya meng-cover subdomain 1-level (`*.e-isp.id`)**:
- **Subdomain 2-level (`api.calo.e-isp.id`):** **GAGAL TLS handshake** (`SEC_E_ILLEGAL_MESSAGE` / sertifikat tidak mencakup level-2). Jangan digunakan.
- **Subdomain 1-level (LOLOS TLS & HTTP/3):**
  - **Web SaaS & Admin Hub:** `https://calo.e-isp.id` → service `calo-studio-web` (port `80`)
  - **OpenAI-Compatible Gateway & OpenAPI Docs:** `https://calo-api.e-isp.id/v1` (base URL SDK) dan `https://calo-api.e-isp.id/docs` → service `calo-edge-api` (port `4000`)
  - **Internal Engine Dashboard (Admin):** `https://calo-engine.e-isp.id` → service `omniroute` (port `20128`, **sudah LIVE dan terverifikasi `200 OK` / `/healthz` = `ok`**)

### 1.4 Kenapa `edge-api` (Fastify) di Depan OmniRoute — Bukan Ekspos OmniRoute Langsung?
| Aspek | Ekspos OmniRoute Langsung | Fastify v5 `edge-api` Facade → OmniRoute |
|---|---|---|
| **Keamanan Admin** | OmniRoute melayani `/dashboard` & `/v1` pada port yang sama (`20128`) — berbahaya bagi tenant publik. | `calo-api.e-isp.id` hanya membuka `/v1/*`, `/api/*`, `/docs`, `/health`. Panel engine tetap terisolasi di `calo-engine.e-isp.id`. |
| **Privasi Katalog** | OmniRoute dapat mengembalikan identifier provider/model belakang pada error atau list `/v1/models`. | `edge-api` menyaring `/v1/models` menjadi hanya 8 model CALO dan memaksa field `model` di respons & SSE chunk tetap memakai ID CALO. |
| **Billing Rupiah & QRIS** | OmniRoute tidak memiliki wallet IDR, MDR fee logic, kuota harian free-tier, atau webhook QRIS/Midtrans. | `edge-api` menyimpan ledger atomic IDR (dalam satuan mikro-Rupiah / integer), top-up QRIS/VA webhook, dan escrow balance. |
| **Visual Flow DAG** | Engine statis tidak mengenal node visual pengguna awam (Timeout Fallback, Budget Escalation, Prompt Guard). | `edge-api` mengeksekusi DAG milik user dengan zero-copy `fetch` streaming (`reply.hijack()` / `Readable.fromWeb`) ke OmniRoute. |
| **Kontrak OpenAPI** | Tidak mengekspos skema OpenAPI bisnis + gateway terpadu untuk klien SaaS. | `@fastify/type-provider-typebox` + `@fastify/swagger` menghasilkan OpenAPI 3.1 otomatis sekaligus validasi JSON tercepat. |

---

## 2. THE CALO MODEL FLEET (KATALOG EKSKLUSIF — ZERO VENDOR LEAKS)

CALO membangun identitas komputasi mandiri. Pelanggan memilih model berdasarkan **kecepatan, kepribadian, fungsi, dan biaya**—bukan kode vendor eksternal.

| Model ID | Nama Publik (ID / EN) | Karakter & Keahlian | Kecepatan (Tokens/s) | Harga per 1M Token (Input / Output) | Tier Akses |
|---|---|---|---|---|---|
| `calo-tuyul` | **CALO TUYUL**<br>*(The Pocket Goblin)* | Kecil, lincah, nyolong tugas remeh dalam kedipan mata. Jago routing, spam filtering, ekstraksi JSON, reply chat singkat. | ~180 tps | **GRATIS / FREE**<br>*(Fair Use: 60 RPM, 100k tok/hari)* | Free & Semua |
| `calo-kilat` | **CALO KILAT**<br>*(Sub-Zero Latency)* | Belum selesai mikir, output sudah terkirim. Spesialis autocomplete teks, inline coding real-time, dan voice bot. | ~240 tps | **Rp 500 / Rp 1.000**<br>*($0.03 / $0.06)* | Semua Tier |
| `calo-santai` | **CALO SANTAI**<br>*(The Chill Barista)* | Hangat, santun, asik diajak nongkrong. Spesialis Customer Service WhatsApp/Telegram, copy sosmed, dan obrolan harian. | ~130 tps | **Rp 900 / Rp 1.800**<br>*($0.05 / $0.11)* | Semua Tier |
| `calo-baperan` | **CALO BAPERAN**<br>*(The Sentimental Copywriter)* | Jago bikin hook & caption TikTok/IG yang ngena, storytelling jualan UMKM, dan email marketing persuasif. | ~110 tps | **Rp 1.200 / Rp 2.400**<br>*($0.07 / $0.15)* | Semua Tier |
| `calo-nembak` | **CALO NEMBAK**<br>*(The Fast-Pass)* | Nggak pake antre, eksplorasi ide liar, penulisan kreatif, dan humor satire tanpa birokrasi kaku. | ~120 tps | **Rp 1.500 / Rp 3.000**<br>*($0.09 / $0.18)* | Free (kuota) / Paid |
| `calo-preman` | **CALO PREMAN**<br>*(The Enforcer)* | Gede, berotot, nggak banyak omong. Hajar logika rumit, coding full-stack, bedah dokumen panjang, dan debugging berat. | ~95 tps | **Rp 2.500 / Rp 5.000**<br>*($0.15 / $0.30)* | Starter & Pro |
| `calo-sakti` | **CALO SAKTI**<br>*(The Visionary)* | Mata tajem. Baca foto struk, invoice kusut, tabel rumit, screenshot error, dan diagram arsitektur dalam sekejap. | ~75 tps | **Rp 4.000 / Rp 8.000**<br>*($0.25 / $0.50)* | Starter & Pro |
| `calo-orang-dalem` | **CALO ORANG DALEM**<br>*(The Syndicate Chief)* | Kasta tertinggi untuk penalaran multi-langkah berpresisi tinggi. Lu nggak perlu tanya jalurnya dari mana. | ~45 tps | **Rp 22.000 / Rp 65.000**<br>*($1.35 / $4.00)* | Pro & Syndicate |

> **Aturan Keras Privasi:** Respons `/v1/models`, `/v1/chat/completions`, header HTTP, SSE chunks, log pengguna, dan pesan error **wajib menyamarkan** target mesin belakang. Client hanya melihat `calo-*`.

---

## 3. FLOW VISUAL CANVAS (THE KILLER FEATURE)

Pengguna awam maupun developer menyusun alur permintaan AI lewat **CALO Flow Studio** (`ReactFlow` / `@xyflow/react`) di `https://calo.e-isp.id/studio`:

### 3.1 Tipe Node Resmi (DAG Schema)
1. **Entry Trigger Node (`trigger`):** Mendengarkan panggilan ke alias kustom (mis. `model: "flow:bot-toko"` atau endpoint khusus).
2. **Router / Strategy Node (`router`):**
   - *Mode Irit:* Lempar ke `calo-tuyul` (Gratis); jika panjang prompt > threshold atau flag kompleksitas aktif → eskalasi ke `calo-preman`.
   - *Mode Ngebut:* Langsung tembak `calo-kilat`.
   - *Mode Sultan:* Langsung `calo-orang-dalem`.
3. **Model & Fallback Chain Node (`model` / `fallback`):**
   - Rantai evakuasi berurutan: `calo-preman` (timeout `3000ms`) → gagal/5xx → `calo-nembak` (timeout `4000ms`) → gagal → `calo-santai`.
4. **Prompt Guard / System Transform Node (`guard`):** Menambahkan system prompt bisnis (mis. aturan CS toko, batas bahasa, format JSON paksa) tanpa harus ditulis ulang di aplikasi klien.
5. **Output Stream Node (`output`):** Mengembalikan stream SSE OpenAI-compatible ke klien beserta ringkasan biaya Rupiah.

### 3.2 Preset Instan untuk Orang Awam
- **Bot CS Toko Online Anti-Tumbang:** `Trigger → Guard (CS Toko Ramah) → calo-santai → fallback calo-tuyul → Output`
- **Tukang Bedah Coding & Skripsi:** `Trigger → calo-preman → fallback calo-nembak → Output`
- **Mode Irit Total (Rp 0):** `Trigger → calo-tuyul → Output`

---

## 4. RISET PASAR INDONESIA, HARGA & UNIT ECONOMICS (DATA TERVERIFIKASI)

### 4.1 Benchmark Kompetitor AI Gateway Indonesia vs Global
| Pemain | Positioning & Model Pembayaran | Harga / Paket (IDR) | Kelemahan yang Dimanfaatkan CALO |
|---|---|---|---|
| **Arusly (`arusly.my.id`)** | Pay-as-you-go agregator lokal, top-up QRIS mulai **Rp 10.000**. | Rp 1.000 – Rp 580.000 / 1M token. | Katalog masih memajang puluhan nama model mentah vendor; tidak ada Visual Flow Canvas. |
| **Sistematis AI (`sistematis.ai`)** | Pakai alias sendiri (`SAI 1.0 – 1.4`), paket bulanan & kuota. | Rp 99.000 – Rp 1.419.000 / bulan. | Tidak berfokus pada micro-topup Rp 10k tanpa langganan atau fallback builder visual. |
| **API Indonesia (`apiindonesia.id`)** | Paket dev lokal berlangganan. | Rp 49.000 / Rp 149.000 / bulan. | Kurang fleksibel untuk skema OpenAI drop-in murni + drag-and-drop failover. |
| **DataByte (`ai.databyte.co.id`)** | Gateway korporat / B2B Indonesia. | Custom / enterprise pricing. | Terlalu formal bagi kreator, UMKM, dan indie hacker Gen Z. |
| **DeepInfra / OpenRouter (Global)** | Cost-leader & agregator global. | ~$0.05 – $15 / 1M token (Kartu Kredit USD). | Wajib kartu kredit internasional/USD, ratusan nama teknis membingungkan pemula. |

### 4.2 Struktur Tier & Paket CALO
| Paket | Biaya Bulanan | Kuota / Saldo Termasuk | Kapabilitas & Batas | Metode Bayar |
|---|---|---|---|---|
| **PENGANGGURAN** *(Free)* | **Rp 0** | 100.000 token/hari `calo-tuyul` + 10.000 token/hari `calo-nembak` | 1 API Key, 60 RPM, 1 Visual Flow, OpenAI SDK | Tanpa kartu |
| **HUSTLER** *(Pay-As-You-Go)* | **Rp 0** *(Top-up QRIS min Rp 10.000 / VA min Rp 50.000)* | Saldo Rupiah non-expiring sesuai nominal bersih | Semua 8 model, 300 RPM, 3 API Key, 5 Visual Flow | QRIS, GoPay, DANA, OVO, ShopeePay, VA |
| **SULTAN** *(Pro Monthly — roadmap)* | **Rp 99.000 / bln** *(belum ditagihkan)* | Saldo komputasi **Rp 75.000** + Unlimited fair-use `calo-tuyul` | 1.000 RPM, 10 API Key, Flow Unlimited, Priority Queue *(roadmap)* | QRIS, E-Wallet, VA |
| **SINDIKAT** *(Agensi / B2B — roadmap)* | **Rp 499.000 / bln** *(belum ditagihkan)* | Saldo komputasi **Rp 400.000** + Dedicated lane | 3.000 RPM, White-label rule, Multi-seat Admin, SLA 99.99% *(roadmap)* | VA, Transfer manual |

> **Status implementasi (v0.2.1):** PENGANGGURAN dan HUSTLER sudah aktif di kode — kuota harian PENGANGGURAN ditegakkan di `preauthorize()`, batas RPM/kunci/alur ada di `TIER_CONFIG`. SULTAN dan SINDIKAT masih **roadmap**: belum ada penagihan langganan bulanan, priority queue, multi-seat, white-label, SLA, maupun pembayaran kartu/USDT/crypto. Metode bayar yang benar-benar diimplementasikan hanya enam: QRIS, DANA, OVO, GoPay, ShopeePay, VA. Top-up memakai Midtrans Snap — checkout hosted dan webhook settlement otomatis — pada deployment yang sudah mengisi kredensial Midtrans; deployment tanpa kredensial tetap mengonfirmasi invoice secara manual oleh operator.

### 4.3 Kalkulasi Biaya Payment Gateway Indonesia (BI / Midtrans MDR Benchmark)
Data biaya transaksi (Merchant Discount Rate) pasar Indonesia menjadi dasar kebijakan minimum top-up CALO agar margin tidak tergerus biaya admin:

| Kanal Bayar | Biaya MDR Benchmark | Beban pada Top-Up Rp 10.000 | Beban pada Top-Up Rp 50.000 | Aturan Produk CALO |
|---|---|---|---|---|
| **QRIS** *(BI / Midtrans)* | **0.7%** *(PPN inklusif standar)* | **Rp 70** (0.7%) | **Rp 350** (0.7%) | **Kanal Utama Micro Top-Up.** Minimum **Rp 10.000** (CALO tanggung MDR Rp 70!). |
| **DANA / OVO** | **1.5%** + PPN (~1.67%) | ~Rp 167 (1.67%) | ~Rp 833 (1.67%) | Minimum **Rp 15.000**. |
| **GoPay / ShopeePay** | **2.0%** *(PPN inklusif)* | Rp 200 (2.0%) | Rp 1.000 (2.0%) | Minimum **Rp 15.000**. |
| **Virtual Account (BCA/Mandiri/BNI/BRI)** | **Rp 4.000** + PPN (~**Rp 4.440** flat) | **44.4% (RUGI!)** | ~8.88% | **Wajib Minimum Rp 50.000** (atau flat fee diteruskan eksplisit di bawah Rp 100k). |

### 4.4 Unit Economics & Arbitrase Margin
- **Biaya mesin belakang:** Pool mesin lokal `ollama` + agregator internal `freellmapi` / `magpie` / wholesale compute berkisar **Rp 0 – Rp 1.500 per 1M token** untuk tier ringan-menengah, serta harga grosir terkelola untuk tier berat.
- **Harga jual CALO:** **Rp 500 – Rp 65.000 per 1M token**.
- **Gross Margin target:** **60% – 85%** pada trafik berbayar, sementara Free Tier (`calo-tuyul`) dikunci strictly pada kapasitas idle `ollama` + rate limit `60 RPM` di Redis.

---

## 5. FLOW END-TO-END: CUSTOMER → ADMIN → ENGINE

Bagian ini menjawab secara spesifik bagaimana **Pelanggan**, **Admin**, dan **Engine Stack** terhubung langkah demi langkah:

### 5.1 Alur Pelanggan (`https://calo.e-isp.id` → `https://calo-api.e-isp.id`)
```text
[1. Daftar / Masuk] https://calo.e-isp.id
    → User pilih Bahasa (ID/EN), login (Email/OAuth/Magic Token).
    → `edge-api` membuat tenant + dompet Rupiah (`balance_micro_idr = 0`, tier = `PENGANGGURAN`)
    → Otomatis terbitkan 1 API Key berformat `calo_live_sk_<random>` (hanya hash SHA-256 disimpan di DB; cache lookup di Redis).

[2. Pilih Model atau Rakit Visual Flow] https://calo.e-isp.id/studio
    → User awam pilih preset (mis. "Bot CS Anti-Tumbang") atau susun node di ReactFlow canvas.
    → Canvas diserialisasi menjadi JSON DAG tersimpan di `edge-api` (`POST /api/flows`).
    → User dev langsung salin `base_url = https://calo-api.e-isp.id/v1` dan `api_key`.

[3. Top-Up Saldo via QRIS / VA] https://calo.e-isp.id/billing
    → User pilih nominal (mis. Rp 15.000 via QRIS → MDR 0.7% = Rp 105).
    → `edge-api` (`POST /api/billing/topup`) membuat invoice `PENDING`, menerima webhook terverifikasi HMAC, mengkredit `wallet_ledger` secara idempoten.

[4. Panggil API dari Aplikasi User] POST https://calo-api.e-isp.id/v1/chat/completions
    → Header: `Authorization: Bearer calo_live_sk_xxxx`
    → Body: `{"model": "calo-preman", "messages": [...], "stream": true}` (atau `"model": "flow:bot-toko"`).
    → `edge-api` dalam <10ms:
      (a) Validasi key + cek rate limit RPM di `omniroute-redis:6379`.
      (b) Cek saldo IDR (atau kuota gratis harian untuk `calo-tuyul` / `calo-nembak`).
      (c) Resolve alias/DAG `calo-preman` → daftar target rute terurut di OmniRoute (mis. primary `pool-heavy-a`, fallback `pool-creative-b`).
      (d) Teruskan request ke `http://omniroute:20128/v1/chat/completions` memakai server key internal OmniRoute.
      (e) Pipe SSE stream langsung ke klien sambil menyamarkan `model` di setiap chunk menjadi `calo-preman`.
      (f) Setelah stream selesai, hitung token (`prompt_tokens`, `completion_tokens`), potong `wallet_ledger`, catat metrik latency & margin ke DB + Redis.
```

### 5.2 Alur Admin (`https://calo.e-isp.id/admin` → `edge-api` → `https://calo-engine.e-isp.id`)
```text
[1. Setup Upstream Pool Sekali di Engine] https://calo-engine.e-isp.id/dashboard
    → Owner/Admin login ke OmniRoute Dashboard (`calo-engine.e-isp.id`), tambahkan koneksi internal:
      • `http://magpie:3430/v1` (dengan `MAGPIE_WEB_KEY`)
      • `http://freellmapi:3001` (provider pool terkelola)
      • `http://ollama:11434` (model lokal gratis untuk `calo-tuyul`)
    → Buat 1 Master Engine API Key internal di OmniRoute, simpan sebagai env `OMNIROUTE_API_KEY` pada `calo-edge-api`.

[2. Mapping Model CALO & Harga Jual] https://calo.e-isp.id/admin
    → Admin login dengan akun role `ADMIN`.
    → Di tab **Switchboard Model**: petakan setiap slug publik (`calo-tuyul` .. `calo-orang-dalem`) ke primary target + fallback target di OmniRoute, serta atur `retail_input_idr`, `retail_output_idr`, dan `estimated_cogs_idr` per 1M token.
    → Perubahan langsung mem-publish invalidation key ke Redis sehingga `edge-api` menerapkan harga & rute baru dalam hitungan milidetik tanpa restart container!

[3. Radar Margin, Escrow & Anti-Abuse]
    → Tab **Radar Keuntungan**: tampilkan Total Escrow Saldo Pelanggan, Pendapatan Kotor, Biaya Upstream, dan Gross Margin per model.
    → Tab **Abuse Shield**: auto-throttle atau revoke API key yang melebihi burst atau terindikasi scraping Free Tier.
```

---

## 6. INTEGRASI OPENAPI & SDK (DROP-IN COMPATIBLE)

Kompatibel penuh dengan OpenAI Chat Completions, Models List, OpenAI Python/Node SDK, LangChain, Cursor, dan Vercel AI SDK. Spesifikasi OpenAPI 3.1 interaktif tersedia otomatis di **`https://calo-api.e-isp.id/docs`** dan **`https://calo-api.e-isp.id/openapi.json`**.

### Contoh cURL
```bash
curl https://calo-api.e-isp.id/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer calo_live_sk_12345678" \
  -d '{
    "model": "calo-preman",
    "messages": [
      {"role": "user", "content": "Tolong buatin script rekap orderan toko online pake Python."}
    ],
    "stream": true
  }'
```

### Contoh Python OpenAI SDK
```python
from openai import OpenAI

client = OpenAI(
    base_url="https://calo-api.e-isp.id/v1",
    api_key="calo_live_sk_12345678"
)

response = client.chat.completions.create(
    model="calo-tuyul",
    messages=[{"role": "user", "content": "Halo Calo, filter pesan spam ini!"}]
)

print(response.choices[0].message.content)
```

---

## 7. CONCRETE MONOREPO BLUEPRINT (PHASE 2 IMPLEMENTATION PLAN)

Setelah Design Freeze disetujui, monorepo dibangun langsung di dalam repo ini (`A-L-L-A-H/mw-ai-gateway-stack`) memakai **Bun Workspaces** agar selaras dengan pipeline auto-deploy Coolify:

```text
mw-ai-gateway-stack/
├── package.json                  # Bun workspace root (`packages/*`, `apps/*`)
├── docker-compose.yml            # Tambah service `calo-edge-api` (:4000) & `calo-studio-web` (:80)
├── packages/
│   └── calo-core/                # Shared TypeBox schemas, 8 CALO models catalog, DAG validator, ID/EN i18n keys
├── apps/
│   ├── edge-api/                 # Fastify v5 + TypeBox + Bun + SQLite WAL + Redis client + OpenAPI 3.1
│   │   ├── Dockerfile
│   │   └── src/
│   │       ├── server.ts         # Fastify v5 + TypeBoxValidatorCompiler + @fastify/swagger + CORS
│   │       ├── db/               # SQLite schema: users, api_keys, model_routes, flows, wallet_ledger, usage_logs
│   │       ├── engine/           # OmniRoute proxy, SSE chunk model-masking, DAG fallback runner
│   │       ├── routes/
│   │       │   ├── openai.ts     # /v1/models, /v1/chat/completions (streaming & non-streaming)
│   │       │   ├── auth.ts       # /api/auth/* (register, login, session JWT)
│   │       │   ├── studio.ts     # /api/keys, /api/flows, /api/usage, /api/billing/topup + webhook
│   │       │   └── admin.ts      # /api/admin/models, /api/admin/margin, /api/admin/tenants
│   │       └── test/             # Unit & integration tests (`bun test`)
│   └── studio-web/               # Vite + React 19 + Tailwind v4 + @xyflow/react + bilingual ID/EN
│       ├── Dockerfile            # Multi-stage Vite build → Nginx/Caddy static serving port 80
│       └── src/
│           ├── pages/            # Landing (Grunge Manifesto), Auth, Playground, Visual Flow Studio, Billing, Admin Hub
│           ├── components/       # Custom ReactFlow nodes (Trigger/Router/Model/Fallback/Guard/Output)
│           └── i18n/             # Bilingual ID/EN dictionary (konsisten dengan BRAND_MANIFESTO.md & COPY.md)
```

### Binding Domain Coolify (`docker_compose_domains`) Saat Deploy SaaS:
- `calo-studio-web` → `https://calo.e-isp.id:80`
- `calo-edge-api` → `https://calo-api.e-isp.id:4000`
- `omniroute` → `https://calo-engine.e-isp.id:20128` *(sudah aktif saat ini)*
