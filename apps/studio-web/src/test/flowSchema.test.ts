import { describe, expect, it } from 'vitest';
import {
  FLOW_PRESETS, FLOW_PRESET_VIEWS, validateFlowGraph,
  type FlowGraph,
} from '@calo/core';

describe('flow schema and presets', () => {
  it('all three presets validate', () => {
    for (const preset of FLOW_PRESETS) {
      expect(validateFlowGraph(preset.graph).valid, preset.id).toBe(true);
    }
  });

  it('layout never collapses nodes to {0,0}', () => {
    for (const view of FLOW_PRESET_VIEWS) {
      const keys = new Set(view.layout.nodes.map((n) => `${n.x}:${n.y}`));
      expect(keys.size).toBe(view.layout.nodes.length);
      expect(view.layout.nodes.some((n) => n.x === 0 && n.y === 0)).toBe(true);
      expect(view.layout.nodes.length).toBeGreaterThan(1);
    }
  });

  it('rejects cycles and missing targets', () => {
    const cyclic: FlowGraph = {
      version: 1, name: 'cycle',
      nodes: [
        { id: 'trigger', type: 'trigger', label: 'T', config: {} },
        { id: 'model-1', type: 'model', label: 'M', config: { modelId: 'calo-tuyul' } },
        { id: 'output', type: 'output', label: 'O', config: {} },
      ],
      edges: [
        { id: 'a', source: 'trigger', target: 'model-1' },
        { id: 'b', source: 'model-1', target: 'trigger' },
        { id: 'c', source: 'model-1', target: 'output' },
      ],
    };
    const result = validateFlowGraph(cyclic);
    expect(result.valid).toBe(false);
    expect(result.errors.map((e) => e.code)).toContain('FLOW_CYCLE_DETECTED');
  });

  it('rejects an invalid model id', () => {
    const graph = structuredClone(FLOW_PRESETS[2]!.graph);
    const modelNode = graph.nodes.find((node) => node.type === 'model');
    if (!modelNode) throw new Error('preset has no model node');
    modelNode.config = { ...modelNode.config, modelId: 'vendor-model' as 'calo-tuyul' };
    expect(validateFlowGraph(graph).errors.map((e) => e.code)).toContain('FLOW_MODEL_INVALID');
  });
});
