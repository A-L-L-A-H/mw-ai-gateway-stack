import type { FlowGraph } from '../schemas/flow.ts';
import { validateFlowGraph } from './validate.ts';

export interface FlowLayoutNode {
  id: string;
  x: number;
  y: number;
}

export interface FlowLayout {
  nodes: FlowLayoutNode[];
  width: number;
  height: number;
}

export const FLOW_LAYOUT_X_STEP = 280;
export const FLOW_LAYOUT_Y_STEP = 160;

/**
 * Column = longest parent chain; row = order within that column.
 * Every node gets a unique (x, y) pair, so canvas and MobileFlowList never
 * collapse onto {x:0,y:0}. Cyclic graphs fall back to declaration order.
 */
export function layoutFlowGraph(graph: FlowGraph): FlowLayout {
  const { topoOrder } = validateFlowGraph(graph);
  const order = topoOrder.length === graph.nodes.length ? topoOrder : graph.nodes.map((node) => node.id);
  const parentOf = new Map(graph.edges.map((edge) => [edge.target, edge.source]));
  const columnOf = new Map<string, number>();
  const rowsInColumn = new Map<number, number>();
  const nodes: FlowLayoutNode[] = [];

  for (const id of order) {
    const parentId = parentOf.get(id);
    const parentColumn = parentId === undefined ? -1 : (columnOf.get(parentId) ?? -1);
    const column = parentColumn + 1;
    columnOf.set(id, column);
    const row = rowsInColumn.get(column) ?? 0;
    rowsInColumn.set(column, row + 1);
    nodes.push({
      id,
      x: column * FLOW_LAYOUT_X_STEP,
      y: row * FLOW_LAYOUT_Y_STEP,
    });
  }

  const columns = Math.max(1, rowsInColumn.size);
  const rows = nodes.length > 0 ? Math.max(...nodes.map((node) => node.y / FLOW_LAYOUT_Y_STEP + 1)) : 1;
  return {
    nodes,
    width: columns * FLOW_LAYOUT_X_STEP,
    height: rows * FLOW_LAYOUT_Y_STEP,
  };
}
