import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import { useI18n } from '../../i18n/index.ts';
import type { FlowNode, FlowNodeType } from '@calo/core';

type FlowNodeConfig = FlowNode['config'];

export interface FlowCanvasNodeData extends Record<string, unknown> {
  label: string;
  kind: FlowNodeType;
  detail?: string | undefined;
  config?: FlowNodeConfig | undefined;
}

export type CanvasNode = Node<FlowCanvasNodeData, 'calo'>;

export function FlowNodeCard({ data, selected }: NodeProps<CanvasNode>): React.JSX.Element {
  const { t } = useI18n();
  const typeKey: Record<FlowNodeType, string> = {
    trigger: 'studio.nodeTrigger', guard: 'studio.nodeGuard', router: 'studio.nodeRouter',
    model: 'studio.nodeModel', fallback: 'studio.nodeFallback', output: 'studio.nodeOutput',
  };
  const variant = data.kind === 'fallback' ? ' node-card-fallback' : data.kind === 'output' ? ' node-card-output' : '';
  return (
    <div className={`node-card${variant}`} data-selected={selected ? 'true' : undefined}
      style={selected ? { outline: '2px solid var(--color-volt)', outlineOffset: 2 } : undefined}>
      <Handle type="target" position={Position.Left} />
      <span className="mono" style={{ color: 'var(--color-volt)' }}>{t(typeKey[data.kind])}</span>
      <strong style={{ display: 'block', marginBlock: '.2rem' }}>{data.label}</strong>
      {data.detail && <span className="mono">{data.detail}</span>}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

export const nodeTypes = { calo: FlowNodeCard };
