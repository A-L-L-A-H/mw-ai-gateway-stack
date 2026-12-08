/**
 * Single source of truth for the 8 CALO native models and their public tiers.
 * Zero vendor identifiers belong in this file or anywhere downstream of it.
 */

export const MODEL_IDS = [
  'calo-tuyul',
  'calo-kilat',
  'calo-santai',
  'calo-baperan',
  'calo-nembak',
  'calo-preman',
  'calo-sakti',
  'calo-orang-dalem',
  'joki-naskah',
  'dukun-kode',
  'adem-adab',
  'penipu-halu',
] as const;

export type ModelId = (typeof MODEL_IDS)[number];

export const TIER_IDS = ['PENGANGGURAN', 'HUSTLER', 'SULTAN', 'SINDIKAT'] as const;
export type TierId = (typeof TIER_IDS)[number];

export interface CaloModel {
  readonly id: ModelId;
  readonly titleId: string;
  readonly titleEn: string;
  readonly personaId: string;
  readonly personaEn: string;
  readonly speedTps: number;
  readonly tier: string;
  /** Retail price per 1M tokens, in micro-IDR (1 IDR = 1_000_000n micro-IDR). */
  readonly retailInputMicroIdrPerMillion: bigint;
  readonly retailOutputMicroIdrPerMillion: bigint;
  /** Estimated upstream cost per 1M tokens, in micro-IDR. */
  readonly cogsInputMicroIdrPerMillion: bigint;
  readonly cogsOutputMicroIdrPerMillion: bigint;
  readonly defaultMaxCompletionTokens: number;
  readonly maxContextTokens: number;
  readonly freeQuotaDailyTokens: number;
}

const M = 1_000_000n;
const idr = (value: number): bigint => BigInt(value) * M;

export const CALO_MODELS: Record<ModelId, CaloModel> = {
  'calo-tuyul': {
    id: 'calo-tuyul',
    titleId: 'CALO TUYUL',
    titleEn: 'CALO TUYUL — The Pocket Goblin',
    personaId: 'Kecil, lincah, nyolong tugas remeh dalam kedipan mata. Jago routing, spam filtering, ekstraksi JSON, reply chat singkat.',
    personaEn: 'Nimble, blazing fast, free-tier goblin built for routing, spam filtering, JSON extraction, and snappy replies.',
    speedTps: 180,
    tier: 'Free & All Tiers',
    retailInputMicroIdrPerMillion: 0n,
    retailOutputMicroIdrPerMillion: 0n,
    cogsInputMicroIdrPerMillion: 0n,
    cogsOutputMicroIdrPerMillion: 0n,
    defaultMaxCompletionTokens: 2048,
    maxContextTokens: 32_000,
    freeQuotaDailyTokens: 100_000,
  },
  'calo-kilat': {
    id: 'calo-kilat',
    titleId: 'CALO KILAT',
    titleEn: 'CALO KILAT — Sub-Zero Latency',
    personaId: 'Belum selesai mikir, output sudah terkirim. Spesialis autocomplete teks, inline coding real-time, dan voice bot.',
    personaEn: 'Sub-zero latency responder built for real-time inline completion and voice bots.',
    speedTps: 240,
    tier: 'All Tiers',
    retailInputMicroIdrPerMillion: idr(500),
    retailOutputMicroIdrPerMillion: idr(1_000),
    cogsInputMicroIdrPerMillion: 0n,
    cogsOutputMicroIdrPerMillion: 0n,
    defaultMaxCompletionTokens: 2048,
    maxContextTokens: 64_000,
    freeQuotaDailyTokens: 0,
  },
  'calo-santai': {
    id: 'calo-santai',
    titleId: 'CALO SANTAI',
    titleEn: 'CALO SANTAI — The Chill Barista',
    personaId: 'Hangat, santun, asik diajak nongkrong. Spesialis Customer Service WhatsApp/Telegram, copy sosmed, dan obrolan harian.',
    personaEn: 'Warm, conversational specialist for customer support and everyday social copy.',
    speedTps: 130,
    tier: 'All Tiers',
    retailInputMicroIdrPerMillion: idr(900),
    retailOutputMicroIdrPerMillion: idr(1_800),
    cogsInputMicroIdrPerMillion: idr(120),
    cogsOutputMicroIdrPerMillion: idr(240),
    defaultMaxCompletionTokens: 4096,
    maxContextTokens: 64_000,
    freeQuotaDailyTokens: 0,
  },
  'calo-baperan': {
    id: 'calo-baperan',
    titleId: 'CALO BAPERAN',
    titleEn: 'CALO BAPERAN — The Sentimental Copywriter',
    personaId: 'Jago bikin hook & caption TikTok/IG yang ngena, storytelling jualan UMKM, dan email marketing persuasif.',
    personaEn: 'Persuasive hook writer for social feeds, storytelling campaigns, and conversion copy.',
    speedTps: 110,
    tier: 'All Tiers',
    retailInputMicroIdrPerMillion: idr(1_200),
    retailOutputMicroIdrPerMillion: idr(2_400),
    cogsInputMicroIdrPerMillion: idr(150),
    cogsOutputMicroIdrPerMillion: idr(300),
    defaultMaxCompletionTokens: 4096,
    maxContextTokens: 64_000,
    freeQuotaDailyTokens: 0,
  },
  'calo-nembak': {
    id: 'calo-nembak',
    titleId: 'CALO NEMBAK',
    titleEn: 'CALO NEMBAK — The Fast-Pass',
    personaId: 'Nggak pake antre, eksplorasi ide liar, penulisan kreatif, dan humor satire tanpa birokrasi kaku.',
    personaEn: 'Zero-friction creative sprinter for ideation, drafting, and bold tonal variety.',
    speedTps: 120,
    tier: 'Free Quota & Paid',
    retailInputMicroIdrPerMillion: idr(1_500),
    retailOutputMicroIdrPerMillion: idr(3_000),
    cogsInputMicroIdrPerMillion: idr(200),
    cogsOutputMicroIdrPerMillion: idr(400),
    defaultMaxCompletionTokens: 4096,
    maxContextTokens: 64_000,
    freeQuotaDailyTokens: 10_000,
  },
  'calo-preman': {
    id: 'calo-preman',
    titleId: 'CALO PREMAN',
    titleEn: 'CALO PREMAN — The Enforcer',
    personaId: 'Gede, berotot, nggak banyak omong. Hajar logika rumit, coding full-stack, bedah dokumen panjang, dan debugging berat.',
    personaEn: 'Heavy-duty enforcer for full-stack code generation, complex reasoning, and long documents.',
    speedTps: 95,
    tier: 'Starter & Pro',
    retailInputMicroIdrPerMillion: idr(2_500),
    retailOutputMicroIdrPerMillion: idr(5_000),
    cogsInputMicroIdrPerMillion: idr(350),
    cogsOutputMicroIdrPerMillion: idr(700),
    defaultMaxCompletionTokens: 8192,
    maxContextTokens: 128_000,
    freeQuotaDailyTokens: 0,
  },
  'calo-sakti': {
    id: 'calo-sakti',
    titleId: 'CALO SAKTI',
    titleEn: 'CALO SAKTI — The Visionary',
    personaId: 'Mata tajem. Baca foto struk, invoice kusut, tabel rumit, screenshot error, dan diagram arsitektur dalam sekejap.',
    personaEn: 'Multi-modal specialist for parsing invoices, screenshots, tables, and architecture diagrams.',
    speedTps: 75,
    tier: 'Starter & Pro',
    retailInputMicroIdrPerMillion: idr(4_000),
    retailOutputMicroIdrPerMillion: idr(8_000),
    cogsInputMicroIdrPerMillion: idr(600),
    cogsOutputMicroIdrPerMillion: idr(1_200),
    defaultMaxCompletionTokens: 8192,
    maxContextTokens: 128_000,
    freeQuotaDailyTokens: 0,
  },
  'calo-orang-dalem': {
    id: 'calo-orang-dalem',
    titleId: 'CALO ORANG DALEM',
    titleEn: 'CALO ORANG DALEM — The Syndicate Chief',
    personaId: 'Kasta tertinggi untuk penalaran multi-langkah berpresisi tinggi. Lu nggak perlu tanya jalurnya dari mana.',
    personaEn: 'Flagship tier for deep multi-step synthesis and high-stakes analytical accuracy.',
    speedTps: 45,
    tier: 'Pro & Syndicate',
    retailInputMicroIdrPerMillion: idr(22_000),
    retailOutputMicroIdrPerMillion: idr(65_000),
    cogsInputMicroIdrPerMillion: idr(6_000),
    cogsOutputMicroIdrPerMillion: idr(18_000),
    defaultMaxCompletionTokens: 16_384,
    maxContextTokens: 200_000,
    freeQuotaDailyTokens: 0,
  },
  // New alias models - copy donor models, change only id, display name, and description
  'joki-naskah': {
    id: 'joki-naskah',
    titleId: 'JOKI NASKAH',
    titleEn: 'JOKI NASKAH — The Task Proxy',
    personaId: 'Alias untuk Google model routing.',
    personaEn: 'Google model alias for task routing and access.',
    speedTps: 180,
    tier: 'Free & All Tiers',
    retailInputMicroIdrPerMillion: 0n,
    retailOutputMicroIdrPerMillion: 0n,
    cogsInputMicroIdrPerMillion: 0n,
    cogsOutputMicroIdrPerMillion: 0n,
    defaultMaxCompletionTokens: 2048,
    maxContextTokens: 32_000,
    freeQuotaDailyTokens: 100_000,
  },
  'dukun-kode': {
    id: 'dukun-kode',
    titleId: 'DUKUN KODE',
    titleEn: 'DUKUN KODE — The Code Mystic',
    personaId: 'Alias untuk Nvidia model routing.',
    personaEn: 'Nvidia model alias for code generation and technical tasks.',
    speedTps: 240,
    tier: 'All Tiers',
    retailInputMicroIdrPerMillion: idr(500),
    retailOutputMicroIdrPerMillion: idr(1_000),
    cogsInputMicroIdrPerMillion: 0n,
    cogsOutputMicroIdrPerMillion: 0n,
    defaultMaxCompletionTokens: 2048,
    maxContextTokens: 64_000,
    freeQuotaDailyTokens: 0,
  },
  'adem-adab': {
    id: 'adem-adab',
    titleId: 'ADEM ADAB',
    titleEn: 'ADEM ADAB — The Elegant Speaker',
    personaId: 'Alias untuk Elabs model routing.',
    personaEn: 'Elabs model alias for multi-modal and creative tasks.',
    speedTps: 130,
    tier: 'All Tiers',
    retailInputMicroIdrPerMillion: idr(900),
    retailOutputMicroIdrPerMillion: idr(1_800),
    cogsInputMicroIdrPerMillion: idr(120),
    cogsOutputMicroIdrPerMillion: idr(240),
    defaultMaxCompletionTokens: 4096,
    maxContextTokens: 64_000,
    freeQuotaDailyTokens: 0,
  },
  'penipu-halu': {
    id: 'penipu-halu',
    titleId: 'PENIPU HALU',
    titleEn: 'PENIPU HALU — The Hallucinator',
    personaId: 'Alias untuk Freellmapi model routing.',
    personaEn: 'Freellmapi model alias for text generation tasks.',
    speedTps: 110,
    tier: 'All Tiers',
    retailInputMicroIdrPerMillion: idr(1_200),
    retailOutputMicroIdrPerMillion: idr(2_400),
    cogsInputMicroIdrPerMillion: idr(150),
    cogsOutputMicroIdrPerMillion: idr(300),
    defaultMaxCompletionTokens: 4096,
    maxContextTokens: 64_000,
    freeQuotaDailyTokens: 0,
  },
} as const;

export interface TierConfig {
  readonly id: TierId;
  readonly rpm: number;
  readonly maxKeys: number;
  readonly maxFlows: number;
  /** Maximum tokens per single completion request for this tier. */
  readonly tierMaxTokens: number;
  /** Monthly subscription credit in micro-IDR (promo credit added each billing cycle). */
  readonly monthlyCreditMicroIdr: number;
}

export const TIER_CONFIG: Record<TierId, TierConfig> = {
  PENGANGGURAN: { id: 'PENGANGGURAN', rpm: 60, maxKeys: 1, maxFlows: 1, tierMaxTokens: 8_192, monthlyCreditMicroIdr: 0 },
  HUSTLER: { id: 'HUSTLER', rpm: 300, maxKeys: 3, maxFlows: 5, tierMaxTokens: 32_000, monthlyCreditMicroIdr: 0 },
  SULTAN: { id: 'SULTAN', rpm: 1_000, maxKeys: 10, maxFlows: Number.POSITIVE_INFINITY, tierMaxTokens: 128_000, monthlyCreditMicroIdr: 400_000_000_000 }, // Rp 400.000
  SINDIKAT: { id: 'SINDIKAT', rpm: 3_000, maxKeys: 50, maxFlows: Number.POSITIVE_INFINITY, tierMaxTokens: 200_000, monthlyCreditMicroIdr: 2_000_000_000_000 }, // Rp 2.000.000
};

export function isModelId(value: unknown): value is ModelId {
  return typeof value === 'string' && (MODEL_IDS as readonly string[]).includes(value);
}

export function isTierId(value: unknown): value is TierId {
  return typeof value === 'string' && (TIER_IDS as readonly string[]).includes(value);
}

export function getModel(id: ModelId): CaloModel {
  return CALO_MODELS[id];
}