import { isModelId } from '../catalog.ts';
import type { FlowGraph, FlowNode } from '../schemas/flow.ts';

export interface FlowValidationError {
  code: string;
  messageKey: string;
  nodeId?: string;
}

export interface FlowValidationResult {
  valid: boolean;
  errors: FlowValidationError[];
  topoOrder: string[];
}

/**
 * Deterministic DAG validation. Kahn's algorithm gives one stable topological
 * order: nodes are queued in declaration order, then their outgoing edges are
 * walked in declaration order.
 */
export function validateFlowGraph(graph: FlowGraph): FlowValidationResult {
  const errors: FlowValidationError[] = [];
  const nodeIds = new Set<string>();

  if (graph.version !== 1) {
    errors.push({ code: 'FLOW_VERSION_UNSUPPORTED', messageKey: 'flow.error.versionUnsupported' });
  }
  if (graph.nodes.length < 2 || graph.nodes.length > 64) {
    errors.push({ code: 'FLOW_NODE_COUNT_INVALID', messageKey: 'flow.error.nodeCount' });
  }

  for (const node of graph.nodes) {
    if (nodeIds.has(node.id)) {
      errors.push({ code: 'FLOW_DUPLICATE_NODE', messageKey: 'flow.error.duplicateNode', nodeId: node.id });
    }
    nodeIds.add(node.id);
    if (node.type === 'model' || node.type === 'fallback') {
      const modelId = node.config.modelId;
      if (modelId === undefined || !isModelId(modelId)) {
        errors.push({ code: 'FLOW_MODEL_INVALID', messageKey: 'flow.error.modelInvalid', nodeId: node.id });
      }
    }
  }

  const triggers = graph.nodes.filter((n) => n.type === 'trigger');
  const outputs = graph.nodes.filter((n) => n.type === 'output');
  if (triggers.length !== 1) {
    errors.push({ code: 'FLOW_TRIGGER_COUNT_INVALID', messageKey: 'flow.error.triggerCount' });
  }
  if (outputs.length < 1) {
    errors.push({ code: 'FLOW_OUTPUT_COUNT_INVALID', messageKey: 'flow.error.outputCount' });
  }

  const outgoing = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  for (const id of nodeIds) {
    outgoing.set(id, []);
    indegree.set(id, 0);
  }
  for (const edge of graph.edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
      errors.push({ code: 'FLOW_EDGE_ENDPOINT_INVALID', messageKey: 'flow.error.edgeEndpoint', nodeId: edge.source });
      continue;
    }
    outgoing.get(edge.source)?.push(edge.target);
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const node of graph.nodes) {
    if ((indegree.get(node.id) ?? 0) === 0) queue.push(node.id);
  }
  const topoOrder: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift();
    if (id === undefined) break;
    topoOrder.push(id);
    for (const next of outgoing.get(id) ?? []) {
      const remaining = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, remaining);
      if (remaining === 0) queue.push(next);
    }
  }
  if (topoOrder.length !== nodeIds.size) {
    errors.push({ code: 'FLOW_CYCLE_DETECTED', messageKey: 'flow.error.cycle' });
  }

  const triggerId = triggers[0]?.id;
  if (triggerId !== undefined) {
    const reachable = new Set<string>([triggerId]);
    const stack = [triggerId];
    while (stack.length > 0) {
      const id = stack.pop();
      if (id === undefined) continue;
      for (const next of outgoing.get(id) ?? []) {
        if (!reachable.has(next)) {
          reachable.add(next);
          stack.push(next);
        }
      }
    }
    if (!outputs.some((node) => reachable.has(node.id))) {
      errors.push({ code: 'FLOW_OUTPUT_UNREACHABLE', messageKey: 'flow.error.outputUnreachable' });
    }
    for (const node of graph.nodes) {
      if (!reachable.has(node.id)) {
        errors.push({ code: 'FLOW_NODE_DISCONNECTED', messageKey: 'flow.error.nodeDisconnected', nodeId: node.id });
      }
    }
  }

  return { valid: errors.length === 0, errors, topoOrder };
}

/** Model/fallback chains are evaluated in topo order; exported for consumers. */
export function orderedNodes(graph: FlowGraph, topoOrder: readonly string[]): FlowNode[] {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  return topoOrder.flatMap((id) => {
    const node = byId.get(id);
    return node ? [node] : [];
  });
}
