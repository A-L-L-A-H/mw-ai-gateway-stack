# CALO — Official Bilingual Copy & Messaging (`calo.e-isp.id`)

*Street-smart, grunge, chaos terkontrol, Gen Z. Dibuat untuk orang awam, UMKM, dan indie hacker yang cuma butuh AI kenceng, murah, bisa bayar QRIS, tanpa hafal istilah teknis.*

---

## Hero (ID / EN)

**ID**
> Dunia nggak butuh lagi landing page ungu korporat.
> Lu cuma butuh AI yang nyala cepet, bayarnya bisa QRIS gocapan, ada alur visual segampang nyambungin kabel colokan, dan nggak tumbang tengah malam.
> **CALO.** Satu kunci buat semua jalur intelijen. Gratis buat mulai. Chaos level: terkontrol.

**EN**
> The world doesn't need another purple-gradient corporate AI pitch.
> You just need fast intelligence, local QRIS/wallet top-ups or global cards, a visual drag-and-drop fallback flow, and zero Big-Tech drama.
> **CALO.** One key. Full-throttle routing. Free to start. Chaos level: contained.

---

## Apa itu CALO? / What is CALO?

- **ID:** CALO adalah **Calo Resmi AI Dunia**. Satu akun, satu API key, langsung dapet akses ke armada model siap tempur milik CALO tanpa perlu daftar ke puluhan provider luar, tanpa pusing kode model yang ribet, dan tanpa kartu kredit luar negeri. Tinggal pilih karakter modelnya, sambungin node flow-nya, beres.
- **EN:** CALO is your underground high-performance AI syndicate. One account, one drop-in OpenAI-compatible key, instant access to CALO's native model fleet—no juggling provider accounts, no decoding cryptic model strings, and built-in visual fallback chains.

---

## Siapa yang Cocok? / Who is it for?

| Segmen | ID | EN |
|---|---|---|
| **Hustler / UMKM Digital** | AI buat CS WhatsApp, caption jualan, rekap struk, sampai balas chat toko. Top-up mulai Rp 10.000 via QRIS. | AI for customer support, store copy, receipt OCR, and ops automation. Top up from Rp 10k via QRIS. |
| **Indie Hacker / Gen Z Dev** | Satu endpoint OpenAI-compatible (`calo-api.e-isp.id/v1`), auto-fallback anti-tumbang, latency routing <15ms. | Drop-in OpenAI-compatible endpoint (`calo-api.e-isp.id/v1`), automatic failover, sub-15ms routing overhead. |
| **Kreator & Freelancer** | Pilih model berkarakter sesuai mood kerja: ngebut, santai, puitis, atau brutal ngeberesin tugas berat. | Pick character-driven models tailored per task—from instant spam filtering to heavy multi-step synthesis. |
| **Agensi & Tim Produk** | Kontrol kuota, pantau margin & penggunaan real-time, atur jalur failover lewat canvas visual. | Team rate limits, real-time usage telemetry, and visual node-based routing policies. |

---

## Armada Model Resmi CALO / The CALO Native Fleet

CALO memperkenalkan armada model eksklusif kami sendiri. Pengguna memilih berdasarkan **kecepatan, karakter kerja, dan biaya**—bukan kode teknis pihak ketiga.

| Model ID | Nama / Persona | Keahlian Utama (ID / EN) | Tier |
|---|---|---|---|
| `calo-tuyul` | **CALO TUYUL** *(The Pocket Goblin)* | **ID:** Lincah, ngebut, gratisan buat tugas remeh: routing, filter spam, ekstraksi JSON, balas chat kilat.<br>**EN:** Nimble, blazing fast, free-tier goblin built for routing, spam filtering, JSON extraction, and snappy replies. | Free & All Tiers |
| `calo-kilat` | **CALO KILAT** *(Sub-Zero Latency)* | **ID:** Belum selesai mikir, jawabannya udah nongol. Cocok buat autocomplete & voice/chat real-time.<br>**EN:** Sub-zero latency responder built for real-time inline completion and voice bots. | All Tiers |
| `calo-santai` | **CALO SANTAI** *(The Chill Barista)* | **ID:** Ramah, luwes, gaya tongkrongan santun. Jagoan admin CS WhatsApp, Telegram, & copy harian.<br>**EN:** Warm, conversational specialist for customer support and everyday social copy. | All Tiers |
| `calo-baperan` | **CALO BAPERAN** *(Sentimental Copywriter)* | **ID:** Spesialis storytelling jualan, caption TikTok/IG yang ngena, dan email persuasif.<br>**EN:** Persuasive hook writer for social feeds, storytelling campaigns, and conversion copy. | All Tiers |
| `calo-nembak` | **CALO NEMBAK** *(The Fast-Pass)* | **ID:** Nggak pake antre, ide liar & eksploratif. Cocok buat brainstorming dan penulisan kreatif.<br>**EN:** Zero-friction creative sprinter for ideation, drafting, and bold tonal variety. | Free Quota & Paid |
| `calo-preman` | **CALO PREMAN** *(The Enforcer)* | **ID:** Berotot, dingin, langsung eksekusi. Hajar coding full-stack, logika kompleks, dan dokumen panjang.<br>**EN:** Heavy-duty enforcer for full-stack code generation, complex reasoning, and long documents. | Starter & Pro |
| `calo-sakti` | **CALO SAKTI** *(The Visionary)* | **ID:** Mata tajem buat baca foto struk, tabel kusut, tangkapan layar error, dan diagram sistem.<br>**EN:** Multi-modal specialist for parsing invoices, screenshots, tables, and architecture diagrams. | Starter & Pro |
| `calo-orang-dalem` | **CALO ORANG DALEM** *(The Syndicate Chief)* | **ID:** Kasta tertinggi buat sintesis multi-langkah berpresisi tinggi. Lu nggak perlu tanya jalurnya dari mana.<br>**EN:** Flagship tier for deep multi-step synthesis and high-stakes analytical accuracy. | Pro & Syndicate |

> *Catatan untuk Admin:* Routing internal di balik setiap model CALO dikelola secara penuh oleh admin di **Admin Hub** dan engine **OmniRoute**—tanpa pernah mengekspos identitas provider/model belakang ke klien atau respons API.

---

## Fitur Unggulan / Key Features

1. **Satu Kunci, Semua Jalur (`One Key, Every Route`)** — Satu API key `calo_live_sk_...` kompatibel langsung dengan OpenAI SDK, LangChain, Cursor, Vercel AI SDK, dan skrip bot WhatsApp.
2. **Visual Flow Canvas (`Drag, Wire, Survive`)** — Susun jalur prioritas dan fallback secara visual: misal `calo-preman` → timeout > 3s → `calo-nembak` → `calo-santai`.
3. **Gratis Untuk Mulai (`PENGANGGURAN` Tier)** — Mulai Rp 0 dengan kuota harian `calo-tuyul` + jatah coba `calo-nembak`. Tanpa kartu kredit.
4. **Top-Up Rasa Lokal (`QRIS & E-Wallet`)** — Isi saldo mulai Rp 10.000 lewat QRIS, GoPay, DANA, OVO, ShopeePay, atau VA (Rp 50.000+). Pembayaran diproses aman lewat Midtrans; saldo otomatis masuk setelah pembayaran dikonfirmasi.
5. **Dwibahasa ID / EN (`Bilingual Native`)** — Ganti bahasa antarmuka satu klik di header tanpa terjemahan kaku.

---

## Flow Pelanggan / Customer Flow

```text
1. Masuk ke https://calo.e-isp.id (Daftar gratis 10 detik)
   ↓
2. Salin API Key instan (calo_live_sk_xxxx) & base_url: https://calo-api.e-isp.id/v1
   ↓
3. Pakai langsung model gratis (`calo-tuyul`) atau rakit jalur di Visual Flow Canvas
   ↓
4. Top-up saldo santai via QRIS mulai Rp 10.000 kalau butuh power lebih gede
   ↓
5. Pantau pemakaian token, saldo Rupiah, dan latency real-time di dashboard
```

---

## Flow Admin / Admin Flow

```text
1. Pantau Radar Margin & Saldo Escrow di Admin Hub (https://calo.e-isp.id/admin)
   ↓
2. Atur harga jual per 1M token & paket langganan secara instan
   ↓
3. Petakan setiap model CALO ke pool mesin di OmniRoute Engine (https://calo-engine.e-isp.id)
   ↓
4. Aktifkan failover otomatis & shield anti-scraping Free Tier di Redis rate-limiter
```

---

## Endpoint Resmi / Official Surfaces

- **Web Portal & Visual Studio:** `https://calo.e-isp.id`
- **OpenAI-Compatible Edge Gateway:** `https://calo-api.e-isp.id/v1`
- **OpenAPI / Swagger Docs (Edge):** `https://calo-api.e-isp.id/docs`
- **Internal Engine Dashboard (Admin Only):** `https://calo-engine.e-isp.id/dashboard`

---

*CALO — Calo Resmi AI Dunia. Tampilan jalanan, mesin militer.*
