import { describe, expect, test } from 'bun:test';
import {
  CALO_MODELS,
  MODEL_IDS,
  TIER_CONFIG,
  buildErrorEnvelope,
  formatIdr,
  getModel,
  isModelId,
  idrToMicro,
  microToIdrFloor,
  calculateTokenCostMicro,
  calculatePreauthMicroIdr,
  calculateTopupBreakdown,
  validateFlowGraph,
  layoutFlowGraph,
  FLOW_PRESETS,
  FLOW_PRESET_VIEWS,
  sanitizeUpstreamResponse,
  sanitizeUpstreamChunk,
  redactVendorText,
  type FlowGraph,
} from './index.ts';

describe('catalog', () => {
  test('all 8 native models are present with unique ids and bilingual metadata', () => {
    expect(MODEL_IDS).toHaveLength(12);
    expect(new Set(MODEL_IDS).size).toBe(12);
    expect(MODEL_IDS).toEqual([
      'calo-tuyul', 'calo-kilat', 'calo-santai', 'calo-baperan',
      'calo-nembak', 'calo-preman', 'calo-sakti', 'calo-orang-dalem',
      'joki-naskah', 'dukun-kode', 'adem-adab', 'penipu-halu',
    ]);
    for (const id of MODEL_IDS) {
      const model = CALO_MODELS[id];
      expect(model.id).toBe(id);
      expect(model.titleId.length).toBeGreaterThan(0);
      expect(model.titleEn.length).toBeGreaterThan(0);
      expect(model.personaId.length).toBeGreaterThan(0);
      expect(model.personaEn.length).toBeGreaterThan(0);
      expect(model.speedTps).toBeGreaterThan(0);
      expect(model.retailOutputMicroIdrPerMillion).toBeGreaterThanOrEqual(model.retailInputMicroIdrPerMillion);
    }
    expect(getModel('calo-sakti').speedTps).toBe(75);
    expect(isModelId('calo-tuyul')).toBe(true);
    expect(isModelId('gpt-anything')).toBe(false);
    // isModelId for new aliases
    expect(isModelId('joki-naskah')).toBe(true);
    expect(isModelId('dukun-kode')).toBe(true);
    expect(isModelId('adem-adab')).toBe(true);
    expect(isModelId('penipu-halu')).toBe(true);
    // findModel returns entry with matching id
    expect(getModel('joki-naskah').id).toBe('joki-naskah');
    expect(getModel('dukun-kode').id).toBe('dukun-kode');
    expect(getModel('adem-adab').id).toBe('adem-adab');
    expect(getModel('penipu-halu').id).toBe('penipu-halu');
    // tier equals the donor model's tier
    expect(getModel('joki-naskah').tier).toBe('Free & All Tiers');  // donor: calo-tuyul
    expect(getModel('dukun-kode').tier).toBe('All Tiers');  // donor: calo-kilat
    expect(getModel('adem-adab').tier).toBe('All Tiers');  // donor: calo-santai
    expect(getModel('penipu-halu').tier).toBe('All Tiers');  // donor: calo-baperan
  });

  test('tier limits match the spec', () => {
    expect(TIER_CONFIG.PENGANGGURAN.rpm).toBe(60);
    expect(TIER_CONFIG.HUSTLER.rpm).toBe(300);
    expect(TIER_CONFIG.SULTAN.rpm).toBe(1_000);
    expect(TIER_CONFIG.SINDIKAT.rpm).toBe(3_000);
    expect(TIER_CONFIG.PENGANGGURAN.maxKeys).toBe(1);
    expect(TIER_CONFIG.SULTAN.maxKeys).toBe(10);
  });

  test('errors carry a stable envelope and no vendor strings', () => {
    const envelope = buildErrorEnvelope({
      code: 'INSUFFICIENT_BALANCE',
      message: 'Saldo nggak cukup, bro.',
      messageKey: 'error.insufficientBalance',
      requestId: 'req_123',
      params: { needed: 10 },
    });
    expect(envelope.error.code).toBe('INSUFFICIENT_BALANCE');
    expect(envelope.error.requestId).toBe('req_123');
    expect(envelope.error.params?.needed).toBe(10);
  });
});

describe('money', () => {
  test('BigInt micro-IDR conversion and formatting', () => {
    expect(idrToMicro(1)).toBe(1_000_000n);
    expect(idrToMicro(15_000)).toBe(15_000_000_000n);
    expect(microToIdrFloor(15_999_999n)).toBe(15n);
    expect(formatIdr(65_000)).toBe('Rp 65.000');
    expect(formatIdr(1_000_000)).toBe('Rp 1.000.000');
  });

  test('token cost uses BigInt micro-IDR rates and rounds up per token', () => {
    expect(calculateTokenCostMicro('calo-preman', 1_000_000, 1_000_000)).toBe(
      idrToMicro(2_500) + idrToMicro(5_000)
    );
    expect(calculateTokenCostMicro('calo-tuyul', 999, 999)).toBe(0n);
    expect(calculateTokenCostMicro('calo-kilat', 1, 1)).toBe(500n + 1_000n);
    expect(calculateTokenCostMicro('calo-orang-dalem', 500_000, 0)).toBe(idrToMicro(11_000));
  });

  test('pre-auth is bounded by the model completion limit', () => {
    expect(calculatePreauthMicroIdr('calo-preman')).toBe(5_000n * 8_192n);
    expect(calculatePreauthMicroIdr('calo-preman', 1_000_000)).toBe(calculatePreauthMicroIdr('calo-preman'));
    expect(calculatePreauthMicroIdr('calo-tuyul', 10)).toBe(0n);
  });

  test('MDR boundaries — QRIS absorbs 0.7% from Rp 10.000', () => {
    const qris = calculateTopupBreakdown(10_000, 'qris');
    expect(qris.mdrCostIdr).toBe(70);
    expect(qris.feePassedToCustomerIdr).toBe(0);
    expect(qris.netCreditedIdr).toBe(10_000);
    expect(() => calculateTopupBreakdown(9_999, 'qris')).toThrow();
  });

  test('MDR boundaries — e-wallet minimum Rp 15.000', () => {
    for (const method of ['dana', 'ovo', 'gopay', 'shopeepay'] as const) {
      expect(() => calculateTopupBreakdown(14_999, method)).toThrow();
      const topup = calculateTopupBreakdown(15_000, method);
      expect(topup.feePassedToCustomerIdr).toBe(0);
      expect(topup.netCreditedIdr).toBe(15_000);
      expect(topup.mdrCostIdr).toBe(method === 'dana' || method === 'ovo' ? 251 : 300);
    }
  });

  test('MDR boundaries — VA flat fee passed below Rp 100.000 only', () => {
    expect(() => calculateTopupBreakdown(49_999, 'va')).toThrow();
    const low = calculateTopupBreakdown(50_000, 'va');
    expect(low.mdrCostIdr).toBe(4_440);
    expect(low.feePassedToCustomerIdr).toBe(4_440);
    expect(low.netCreditedIdr).toBe(45_560);
    const justBelow = calculateTopupBreakdown(99_999, 'va');
    expect(justBelow.feePassedToCustomerIdr).toBe(4_440);
    expect(justBelow.netCreditedIdr).toBe(95_559);
    const atLimit = calculateTopupBreakdown(100_000, 'va');
    expect(atLimit.feePassedToCustomerIdr).toBe(0);
    expect(atLimit.netCreditedIdr).toBe(100_000);
  });

  test('non-integer and unknown-method top-ups throw typed errors', () => {
    expect(() => calculateTopupBreakdown(10_000.5, 'qris')).toThrow();
    expect(() => calculateTopupBreakdown(20_000, 'unknown' as never)).toThrow();
    expect(() => idrToMicro(0.5)).toThrow();
  });
});

const linearGraph: FlowGraph = {
  version: 1,
  name: 'linier',
  nodes: [
    { id: 'trigger', type: 'trigger', config: {} },
    { id: 'model', type: 'model', config: { modelId: 'calo-santai' } },
    { id: 'output', type: 'output', config: {} },
  ],
  edges: [
    { id: 'e1', source: 'trigger', target: 'model' },
    { id: 'e2', source: 'model', target: 'output' },
  ],
};

describe('flow validation', () => {
  test('linear graph is valid with deterministic topo order', () => {
    const result = validateFlowGraph(linearGraph);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.topoOrder).toEqual(['trigger', 'model', 'output']);
  });

  test('cycle detection', () => {
    const cyclic: FlowGraph = {
      ...linearGraph,
      edges: [...linearGraph.edges, { id: 'e3', source: 'output', target: 'trigger' }],
    };
    const result = validateFlowGraph(cyclic);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === 'FLOW_CYCLE_DETECTED')).toBe(true);
  });

  test('unknown model is rejected', () => {
    const bad: FlowGraph = {
      ...linearGraph,
      nodes: linearGraph.nodes.map((n) => n.type === 'model'
        ? { ...n, config: { modelId: 'vendor-model' as never } }
        : n),
    };
    const result = validateFlowGraph(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === 'FLOW_MODEL_INVALID')).toBe(true);
  });

  test('disconnected trigger / unreachable output is rejected', () => {
    const disconnected: FlowGraph = {
      version: 1,
      name: 'putus',
      nodes: [
        { id: 'trigger', type: 'trigger', config: {} },
        { id: 'model', type: 'model', config: { modelId: 'calo-tuyul' } },
        { id: 'output', type: 'output', config: {} },
      ],
      edges: [{ id: 'e1', source: 'model', target: 'output' }],
    };
    const result = validateFlowGraph(disconnected);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === 'FLOW_OUTPUT_UNREACHABLE')).toBe(true);
    expect(result.errors.some((e) => e.code === 'FLOW_NODE_DISCONNECTED')).toBe(true);
  });

  test('node count and trigger count guards', () => {
    const noTrigger: FlowGraph = { ...linearGraph, nodes: linearGraph.nodes.map((n) => n.type === 'trigger' ? { ...n, type: 'guard' as const } : n) };
    expect(validateFlowGraph(noTrigger).errors.some((e) => e.code === 'FLOW_TRIGGER_COUNT_INVALID')).toBe(true);
    const tooFew: FlowGraph = { ...linearGraph, nodes: [linearGraph.nodes[0]!, linearGraph.nodes[2]!], edges: [] };
    expect(validateFlowGraph(tooFew).errors.some((e) => e.code === 'FLOW_OUTPUT_UNREACHABLE')).toBe(true);
  });
});

describe('flow layout', () => {
  test('topological columns use 280/160 steps without collapse', () => {
    const layout = layoutFlowGraph(linearGraph);
    expect(layout.nodes.map((n) => [n.x, n.y])).toEqual([[0, 0], [280, 0], [560, 0]]);
    expect(layout.width).toBe(840);
    expect(layout.height).toBe(160);
  });

  test('branching nodes share a column with distinct rows', () => {
    const branched: FlowGraph = {
      version: 1,
      name: 'cabang',
      nodes: [
        { id: 'trigger', type: 'trigger', config: {} },
        { id: 'a', type: 'model', config: { modelId: 'calo-kilat' } },
        { id: 'b', type: 'fallback', config: { modelId: 'calo-tuyul' } },
        { id: 'output', type: 'output', config: {} },
      ],
      edges: [
        { id: 'e1', source: 'trigger', target: 'a' },
        { id: 'e2', source: 'trigger', target: 'b' },
        { id: 'e3', source: 'a', target: 'output' },
        { id: 'e4', source: 'b', target: 'output' },
      ],
    };
    const layout = layoutFlowGraph(branched);
    const positions = new Map(layout.nodes.map((n) => [n.id, n.x + ',' + n.y]));
    expect(positions.get('trigger')).toBe('0,0');
    expect(positions.get('a')).toBe('280,0');
    expect(positions.get('b')).toBe('280,160');
    expect(new Set(layout.nodes.map((n) => `${n.x},${n.y}`)).size).toBe(4);
  });
});

describe('flow presets', () => {
  test('all 3 presets are valid, laid out, and use CALO ids only', () => {
    expect(FLOW_PRESETS.map((p) => p.id)).toEqual([
      'bot-cs-anti-tumbang', 'bedah-coding-skripsi', 'mode-irit-rp0',
    ]);
    for (const view of FLOW_PRESET_VIEWS) {
      expect(validateFlowGraph(view.graph).valid).toBe(true);
      expect(view.layout.nodes.length).toBe(view.graph.nodes.length);
      expect(new Set(view.layout.nodes.map((n) => `${n.x},${n.y}`)).size).toBe(view.graph.nodes.length);
      expect(JSON.stringify(view.graph)).not.toMatch(/gpt|claude|gemini|openai|anthropic/i);
    }
  });
});

describe('vendor masking', () => {
  const upstream = {
    id: 'chatcmpl-abc123',
    object: 'chat.completion',
    model: 'vendor-ultra-9',
    system_fingerprint: 'fp_vendor_42',
    service_tier: 'scale',
    provider: 'secret-provider',
    upstream: { backend: 'pool-heavy-a' },
    choices: [{
      index: 0,
      message: { role: 'assistant', content: 'User asks: what is Claude? We use OpenAI SDK daily.' },
      finish_reason: 'stop',
    }],
  };

  test('response is masked but conversation text is untouched', () => {
    const clean = sanitizeUpstreamResponse(upstream, 'calo-preman');
    expect(clean.id).toBe('calo-chatcmpl-calo-preman');
    expect(clean.model).toBe('calo-preman');
    expect(clean.system_fingerprint).toBeUndefined();
    expect(clean.service_tier).toBeUndefined();
    expect(clean.provider).toBeUndefined();
    expect(clean.upstream).toBeUndefined();
    expect((clean.choices as Array<{ message: { content: string } }>)[0]?.message.content)
      .toBe('User asks: what is Claude? We use OpenAI SDK daily.');
  });

  test('SSE chunks mask metadata and keep DONE frames', () => {
    const chunk = `data: ${JSON.stringify({
      ...upstream,
      object: 'chat.completion.chunk',
      choices: [{ index: 0, delta: { role: 'assistant', content: 'Halo dari GPT-4' }, finish_reason: null }],
    })}\n\n`;
    const masked = sanitizeUpstreamChunk(chunk, 'calo-santai') as string;
    expect(masked).toContain('"model":"calo-santai"');
    expect(masked).toContain('Halo dari GPT-4');
    expect(masked).not.toContain('system_fingerprint');
    expect(sanitizeUpstreamChunk('data: [DONE]\n\n', 'calo-tuyul')).toBe('data: [DONE]\n\n');
  });

  test('redactVendorText handles error strings and metadata', () => {
    const masked = redactVendorText('Upstream gemini-2.5-pro timeout via openrouter', 'calo-preman');
    expect(masked).not.toMatch(/gemini|openrouter/i);
    expect(masked).toContain('calo-preman');
  });
});