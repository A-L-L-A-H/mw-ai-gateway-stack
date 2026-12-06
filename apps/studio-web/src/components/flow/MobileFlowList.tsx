import { useI18n } from '../../i18n/index.ts';
import type { CanvasNode } from './FlowNodeCard.tsx';

/** Accessible card editor used below 768px; every card keeps its real layout position. */
export function MobileFlowList({ nodes, onChange, selectedId, onSelect }: {
  nodes: CanvasNode[];
  onChange: (nodes: CanvasNode[]) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
}): React.JSX.Element {
  const { t } = useI18n();
  return (
    <ol className="stack" style={{ paddingLeft: 0, listStyle: 'none', margin: 0 }}>
      {nodes.map((node, index) => (
        <li key={node.id} className="panel panel-tight">
          <button type="button" className="btn" aria-pressed={selectedId === node.id}
            onClick={() => onSelect(node.id)}>
            {String(index + 1).padStart(2, '0')} · {node.data.label}
          </button>
          <div className="field" style={{ marginTop: '.6rem' }}>
            <label htmlFor={`mobile-${node.id}`}>{t('studio.nodeLabel')}</label>
            <input id={`mobile-${node.id}`} value={node.data.label}
              onChange={(event) => onChange(nodes.map((item) => item.id === node.id
                ? { ...item, data: { ...item.data, label: event.target.value } } : item))} />
          </div>
          <span className="mono muted">{t('studio.nodes')}: {Math.round(node.position.x)}, {Math.round(node.position.y)}</span>
        </li>
      ))}
    </ol>
  );
}
