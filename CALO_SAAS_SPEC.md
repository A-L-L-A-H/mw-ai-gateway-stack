# CALO.AI — SAAS ARCHITECTURE & PRODUCT SPECIFICATION
**High-Performance AI Broker & Universal Flow Gateway**
*Author: The Batteries (T01 Human Experience · T04 Product Innovation · T05 Systems · T09 Economics) · Target: Indonesia & Global*

---

## 1. EXECUTIVE OVERVIEW & BENCHMARKING

### 1.1 Inspirasi & Benchmark Global vs Masalahnya
Kami menganalisis produk gateway ternama di dunia dan mengidentifikasi celah krusialnya:
1. **NVIDIA NIM (Build.nvidia.com):** Sangat canggih, teroptimasi mikro-arsitektur tensor, tapi terlalu enterprise, rumit untuk orang awam, dan butuh akun korporat.
2. **DeepInfra:** Sangat murah (cost-leader), performa inference cepat, tapi dashboard-nya kaku, hanya untuk developer hard-core, dan bayar harus kartu kredit internasional.
3. **OpenRouter:** Pilihan model melimpah, tapi user dibingungkan dengan ratusan nama model teknis berakhiran `:free`, `-instruct`, `-fp16`. Orang awam pusing memilih antara 15 varian Llama atau Mistral.
4. **Portkey / Helicone:** Gateway enterprise untuk observability, tapi mahal dan bukan untuk pasar massal/kreator.
5. **Dify / Langflow:** Fitur flow sangat kaya, tapi terlalu berat (heavy resource overhead) untuk sekadar gateway API cepat.

### 1.2 Solusi CALO: "Street Simplicity on Top, Raw Speed Underneath"
CALO membalik paradigma:
- **Di Depan (User & Admin UI):** Sederhana, lucu, funky, dwibahasa (ID/EN), bisa top-up mulai **Rp 10.000 via QRIS / GoPay / ShopeePay / VA**, ada Visual Flow Canvas interaktif (drag-and-drop model fallback) yang siapapun mengerti.
- **Di Tengah (Katalog Model CALO):** Pengguna **tidak melihat nama vendor luar** (tidak ada teks Llama, GPT, Qwen, Mistral). Mereka hanya melihat **CALO Native Fleet**—model berkarakter kuat, beridentitas unik, dan terukur peruntukannya.
- **Di Belakang (The Engine):** High-Performance Fastify Facade + OmniRoute Cluster + Redis Stream Caching + Internal Upstream (Magpie/FreeLLMAPI/Ollama). Latensi routing internal **< 15ms**.

```text
               [ CLIENT APPLICATIONS ]
           (Websites, WA Bots, Python, Node, Curl)
                          │
                          ▼ (HTTPS / WSS / SSE)
         ┌─────────────────────────────────────┐
         │       CALO OPENAPI EDGE FACADE      │
         │ (Fastify + TypeProvider / <10ms overhead) │
         │  - Auth (API Key / Bearer JWT)      │
         │  - Rate Limiter & Token Metering    │
         │  - Dynamic Alias Translation        │
         └──────────────────┬──────────────────┘
                            │
                            ▼
         ┌─────────────────────────────────────┐
         │       CALO FLOW ENGINE (DAG)        │
         │  Visual Routing, Fallback, Failover │
         └──────────────────┬──────────────────┘
                            │
                            ▼
         ┌─────────────────────────────────────┐
         │      OMNIROUTE CLUSTER ENGINE       │
         │  (Port 20128 / Redis State Cache)   │
         └───────┬──────────────┬──────────────┘
                 │              │              │
                 ▼              ▼              ▼
           ┌──────────┐   ┌───────────┐   ┌──────────┐
           │  MAGPIE  │   │FREELLMAPI │   │  OLLAMA  │
           │ (:3430)  │   │  (:3001)  │   │ (:11434) │
           └──────────┘   └───────────┘   └──────────┘
```

---

## 2. THE CALO MODEL FLEET (KATALOG EKSKLUSIF)

CALO tidak bertindak sebagai pengecer nama orang. Kami membangun identitas komputasi mandiri. Pelanggan memilih model berdasarkan **performa, kepribadian, kecepatan, dan biaya**.

### Matriks Model CALO

| Model ID | Nama Publik (ID / EN) | Karakter & Keahlian | Kecepatan (Tokens/s) | Harga per 1M Token (Input / Output) | Tier Akses |
|---|---|---|---|---|---|
| `calo-tuyul` | **CALO TUYUL**<br>*(The Pocket Goblin)* | Kecil, lincah, demen nyolong tugas remeh dalam kedipan mata. Jago routing, filtering spam, ekstraksi data JSON, reply chat singkat. | ~180 tps | **GRATIS / FREE**<br>*(Fair Use: 60 req/min)* | Free & Semua |
| `calo-preman` | **CALO PREMAN**<br>*(The Enforcer)* | Gede, berotot, nggak banyak omong. Hajar logika rumit, coding full-stack, bedah dokumen legal tebal, dan tugas berat. | ~95 tps | **Rp 2.500 / Rp 5.000**<br>*($0.15 / $0.30)* | Starter & Pro |
| `calo-orang-dalem` | **CALO ORANG DALEM**<br>*(The Syndicate Chief)* | Kasta tertinggi. Punya akses ke penalaran mendalam dan sintesis multi-langkah. Jangan tanya dapat dari mana, hasilnya selalu presisi. | ~45 tps | **Rp 22.000 / Rp 65.000**<br>*($1.35 / $4.00)* | Pro & Syndicate |
| `calo-nembak` | **CALO NEMBAK**<br>*(The Fast-Pass / Bypass)* | Nggak pake antre, nggak pake birokrasi berbelit. Kreatif, berani beda, eksplorasi ide liar, penulisan cerita, dan humor satire. | ~120 tps | **Rp 1.500 / Rp 3.000**<br>*($0.09 / $0.18)* | Free (kuota) / Paid |
| `calo-santai` | **CALO SANTAI**<br>*(The Chill Barista)* | Hangat, santun, asik diajak nongkrong di warkop. Spesialis Customer Service WhatsApp/Telegram, copy sosmed, dan curhat. | ~130 tps | **Rp 900 / Rp 1.800**<br>*($0.05 / $0.11)* | Semua Tier |
| `calo-kilat` | **CALO KILAT**<br>*(Sub-Zero Latency)* | Belum selesai lo mikir, output sudah terkirim. Spesialis autocomplete teks, real-time code inline, dan voice agent. | ~240 tps | **Rp 500 / Rp 1.000**<br>*($0.03 / $0.06)* | Semua Tier |
| `calo-sakti` | **CALO SAKTI**<br>*(The Visionary / Multi-Modal)* | Matanya tajem. Baca foto struk, invoice kusut, tabel ribet, arsitektur sistem, dan infografis dalam sekejap. | ~75 tps | **Rp 4.000 / Rp 8.000**<br>*($0.25 / $0.50)* | Starter & Pro |
| `calo-baperan` | **CALO BAPERAN**<br>*(The Sentimental Copywriter)* | Gampang tersentuh hatinya. Jago bikin caption TikTok/IG yang bikin netizen mewek, storytelling jualan, dan email marketing persuasif. | ~110 tps | **Rp 1.200 / Rp 2.400**<br>*($0.07 / $0.15)* | Semua Tier |

---

## 3. FLOW VISUAL CANVAS (THE KILLER FEATURE)

Bukan cuma tabel API key! Pengguna awam maupun developer disajikan **CALO Flow Studio**:
Antarmuka node visual (node-graph) interaktif di dashboard:

### 3.1 Node Types
1. **Entry Trigger Node:** Mendengar request masuk pada endpoint tertentu (misal: `/v1/chat/calo-smart-flow`).
2. **Strategy / Router Node:**
   - *Mode Cepat:* Selalu lempar ke `calo-kilat`.
   - *Mode Irit (Budget-Hunter):* Lempar ke `calo-tuyul` (Free), kalau gagal baru eskalasi.
   - *Mode Sultan (Best Quality):* Lempar langsung ke `calo-orang-dalem`.
3. **Fallback Chain Node (Jalur Evakuasi):**
   - Misal: `calo-preman` (Target Utama) → Jika timeout > 3s atau error → Otomatis switch ke `calo-nembak` → Jika masih sibuk → `calo-santai`.
4. **Transform / Prompt Guard Node:** Injeksi instruksi sistem rahasia sebelum dilempar ke mesin.
5. **Output Node:** Stream token kembali ke pelanggan dengan SSE (Server-Sent Events).

### 3.2 Kenapa Ini Menang di Pasar?
- Orang awam tinggal memilih preset flow: **"Bot Toko Online Anti-Tumbang"** atau **"Asisten Skripsi Cerdas & Murah"**.
- Tidak perlu coding logika retry atau fallback di sisi aplikasi mereka.
- Jika satu provider upstream dunia bermasalah, Flow CALO otomatis memindahkan jalur tanpa klien merasakan downtime.

---

## 4. BISNIS, HARGA & REVENUE MODEL (INDONESIA & GLOBAL)

### 4.1 Tier Langganan & Saldo (Hybrid Model)

| Paket | Biaya Langganan | Kuota / Saldo Termasuk | Fitur Utama | Metode Pembayaran |
|---|---|---|---|---|
| **PENGANGGURAN (Free / Hobis)** | **Rp 0 / bulan** | 100.000 Token/hari (`calo-tuyul`) + 10 request `calo-nembak` | 1 API Key, 60 RPM, Kompatibel OpenAI SDK, Akses Komunitas. | Tanpa Kartu Kredit |
| **HUSTLER (Pay-As-You-Go)** | **Rp 0 / bulan**<br>*(Top-Up Minimum Rp 10.000)* | Saldo sesuai nominal top-up (saldo tidak pernah hangus) | Akses semua model, 300 RPM, 3 API Key, Visual Flow Basic, Support WhatsApp. | QRIS, GoPay, OVO, ShopeePay, DANA, BCA/Mandiri VA, Crypto (USDT) |
| **SULTAN (Pro Monthly)** | **Rp 99.000 / bulan** | Saldo komputasi Rp 75.000 + Kuota unlimited `calo-tuyul` | 1.000 RPM, 10 API Key, Visual Flow Unlimited, Priority Latency Queue, Analytics Tim. | Auto-Debit VA, Kartu Kredit, QRIS Langganan |
| **SINDIKAT (Enterprise / Agensi)** | **Rp 499.000 / bulan** | Saldo komputasi Rp 400.000 + Dedicated Rate-Limit | Dedicated Routing, SLA 99.99%, Custom Model Fine-Tune, White-Label Domain, Private Discord Support. | Invoice Perusahaan, Bank Transfer, VA |

### 4.2 Unit Economics & Arbitrase Margin
- Rata-rata biaya upstream (via FreeLLMAPI, Ollama lokal, Magpie pool, atau wholesale DeepInfra): **Rp 300 – Rp 1.500 per 1M token**.
- CALO menjual di harga retail: **Rp 900 – Rp 25.000 per 1M token**.
- **Gross Margin:** berkisar antara **60% – 85%**.
- Saldo Free Tier ditopang oleh idle capacity mesin lokal Ollama + rate-limit ketat pada FreeLLMAPI pool.

---

## 5. DUA PERSPEKTIF FLOW SISTEM

### 5.1 Flow Pelanggan (Customer Experience)
```text
[Langkah 1: Onboarding 10 Detik]
User buka calo.ai → Klik "Mulai Gratis" (OAuth Google / GitHub / No-HP OTP)
       ↓
[Langkah 2: Ambil Kunci]
Dashboard langsung menyapa: "Nih API Key lo: calo_live_xxxx. Simpen baek-baek."
       ↓
[Langkah 3: Pilih Jalur]
User awam: Pilih "Model Si Kecil (Gratis)" atau klik preset flow "Bot Kasir".
User dev: Salin endpoint OpenAI: https://api.calo.ai/v1
       ↓
[Langkah 4: Top Up Santai]
Saldo habis? Scan QRIS Rp 15.000 di Alfamart/BCA Mobile. 3 detik saldo masuk.
       ↓
[Langkah 5: Pantau Real-Time]
Grafik visual live: berapa token kepake, sisa saldo Rupiah, kecepatan response (ms).
```

### 5.2 Flow Administrator (Owner / Business Dashboard)
```text
[Tab 1: Radar Keuntungan & Margin]
- Real-time Gross Margin per model.
- Biaya upstream vs harga jual ke user.
- Saldo deposit user terkumpul (Escrow Float).

[Tab 2: Model & Pricing Switchboard]
- Slider harga per model (Ubah harga jual 1M token instan tanpa deploy ulang).
- Toggle switch upstream: misal alihkan `calo-preman` dari upstream A ke upstream B jika latency > 200ms.

[Tab 3: Abuse & Fraud Shield]
- Auto-ban IP atau API Key yang melakukan scraping berlebih pada Free Tier.
- Deteksi anomali token spike.

[Tab 4: Tenant & User Management]
- Lihat daftar customer, status saldo, top up history, dan log error request.
```

---

## 6. INTEGRASI & OPENAPI SPECIFICATION (DROP-IN COMPATIBLE)

Setiap request kompatibel 100% dengan standard OpenAI, sehingga pengguna dapat langsung mengganti `base_url` di library resmi OpenAI, LangChain, LlamaIndex, Cursor, Claude Code, Vercel AI SDK, dsb.

### Contoh Pemanggilan (cURL)
```bash
curl https://api.calo.ai/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer calo_live_sk_12345678" \
  -d '{
    "model": "calo-preman",
    "messages": [
      {"role": "user", "content": "Tolong bikinin script scraper toko online pake Python."}
    ],
    "stream": true
  }'
```

### Contoh Pemanggilan (Python OpenAI SDK)
```python
from openai import OpenAI

# Drop-in replacement! Cukup ganti base_url dan api_key
client = OpenAI(
    base_url="https://api.calo.ai/v1",
    api_key="calo_live_sk_12345678"
)

response = client.chat.completions.create(
    model="calo-tuyul",  # Gratis & super kenceng
    messages=[{"role": "user", "content": "Halo Calo, cek orderan toko gue!"}]
)

print(response.choices[0].message.content)
```

---

## 7. MONOREPO IMPLEMENTATION ROADMAP

Setelah infrastruktur Docker Compose engine (`mw-ai-gateway-stack`) terpasang stabil:
1. **`apps/edge-api` (High-Performance Facade):**
   - Stack: Fastify v5 + Bun runtime + `@fastify/type-provider-typebox`.
   - Tugas: Auth, dynamic alias mapping, meter token, SSE streaming, rate limit redis.
2. **`apps/studio-web` (Frontend Portal & Visual Flow):**
   - Stack: Vite + React 19 + Tailwind v4 + ReactFlow / xyflow (Canvas visual flow).
   - Fitur: Bilingual ID/EN toggle, QRIS checkout modal, interactive model testing playground.
3. **`apps/admin-hub` (Back-office Control Plane):**
   - Manajemen harga, margin calculator, tenant management, upstream health monitor.
