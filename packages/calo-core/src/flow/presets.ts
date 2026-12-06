import type { FlowGraph } from '../schemas/flow.ts';
import { layoutFlowGraph } from './layout.ts';

export interface FlowPreset {
  id: 'bot-cs-anti-tumbang' | 'bedah-coding-skripsi' | 'mode-irit-rp0';
  nameId: string;
  nameEn: string;
  descriptionId: string;
  descriptionEn: string;
  graph: FlowGraph;
}

const flow = (value: FlowGraph): FlowGraph => value;

export const FLOW_PRESETS: readonly FlowPreset[] = [
  {
    id: 'bot-cs-anti-tumbang',
    nameId: 'Bot CS Toko Online Anti-Tumbang',
    nameEn: 'Anti-Crash Online Store CS Bot',
    descriptionId: 'Trigger → Guard CS Ramah → calo-santai → fallback calo-tuyul → Output',
    descriptionEn: 'Trigger → Friendly CS Guard → calo-santai → calo-tuyul fallback → Output',
    graph: flow({
      version: 1,
      name: 'Bot CS Toko Online Anti-Tumbang',
      nodes: [
        { id: 'trigger', type: 'trigger', label: 'Pesan masuk', config: {} },
        { id: 'guard', type: 'guard', label: 'CS Toko Ramah', config: { prompt: 'Jawab sebagai CS toko yang ramah, singkat, dan solutif dalam bahasa pembeli.' } },
        { id: 'model-santai', type: 'model', label: 'CALO SANTAI', config: { modelId: 'calo-santai' } },
        { id: 'fallback-tuyul', type: 'fallback', label: 'CALO TUYUL', config: { modelId: 'calo-tuyul', timeoutMs: 3000 } },
        { id: 'output', type: 'output', label: 'Balasan ke pelanggan', config: {} },
      ],
      edges: [
        { id: 'e1', source: 'trigger', target: 'guard' },
        { id: 'e2', source: 'guard', target: 'model-santai' },
        { id: 'e3', source: 'model-santai', target: 'fallback-tuyul', label: 'timeout/5xx' },
        { id: 'e4', source: 'fallback-tuyul', target: 'output' },
      ],
    }),
  },
  {
    id: 'bedah-coding-skripsi',
    nameId: 'Tukang Bedah Coding & Skripsi',
    nameEn: 'Code & Thesis Surgeon',
    descriptionId: 'Trigger → calo-preman → fallback calo-nembak → Output',
    descriptionEn: 'Trigger → calo-preman → calo-nembak fallback → Output',
    graph: flow({
      version: 1,
      name: 'Tukang Bedah Coding & Skripsi',
      nodes: [
        { id: 'trigger', type: 'trigger', label: 'Permintaan masuk', config: {} },
        { id: 'model-preman', type: 'model', label: 'CALO PREMAN', config: { modelId: 'calo-preman', timeoutMs: 3000 } },
        { id: 'fallback-nembak', type: 'fallback', label: 'CALO NEMBAK', config: { modelId: 'calo-nembak', timeoutMs: 4000 } },
        { id: 'output', type: 'output', label: 'Hasil bedahan', config: {} },
      ],
      edges: [
        { id: 'e1', source: 'trigger', target: 'model-preman' },
        { id: 'e2', source: 'model-preman', target: 'fallback-nembak', label: 'timeout/5xx' },
        { id: 'e3', source: 'fallback-nembak', target: 'output' },
      ],
    }),
  },
  {
    id: 'mode-irit-rp0',
    nameId: 'Mode Irit Total (Rp 0)',
    nameEn: 'Zero-Rupiah Thrift Mode',
    descriptionId: 'Trigger → calo-tuyul → Output',
    descriptionEn: 'Trigger → calo-tuyul → Output',
    graph: flow({
      version: 1,
      name: 'Mode Irit Total (Rp 0)',
      nodes: [
        { id: 'trigger', type: 'trigger', label: 'Permintaan masuk', config: {} },
        { id: 'model-tuyul', type: 'model', label: 'CALO TUYUL', config: { modelId: 'calo-tuyul' } },
        { id: 'output', type: 'output', label: 'Jawaban gratis', config: {} },
      ],
      edges: [
        { id: 'e1', source: 'trigger', target: 'model-tuyul' },
        { id: 'e2', source: 'model-tuyul', target: 'output' },
      ],
    }),
  },
];

/** Preset graphs are pre-validated and pre-laid out at module load. */
export const FLOW_PRESET_VIEWS = FLOW_PRESETS.map((preset) => ({
  id: preset.id,
  graph: preset.graph,
  layout: layoutFlowGraph(preset.graph),
}));

export function getFlowPreset(id: FlowPreset['id']): FlowPreset | undefined {
  return FLOW_PRESETS.find((preset) => preset.id === id);
}
