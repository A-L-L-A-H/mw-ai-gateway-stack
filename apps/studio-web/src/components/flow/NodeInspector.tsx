import { useI18n } from '../../i18n/index.ts';
import type { CanvasNode } from './FlowNodeCard.tsx';
import type { FlowNode, ModelId } from '@calo/core';

export function NodeInspector({ node, modelIds, onChange }: {
  node: CanvasNode | null;
  modelIds: readonly ModelId[];
  onChange: (patch: Partial<CanvasNode['data']>) => void;
}): React.JSX.Element {
  const { t } = useI18n();
  if (!node) return <aside className="panel stack" aria-labelledby="inspector-title">
    <h2 id="inspector-title" style={{ fontSize: '1rem' }}>{t('studio.inspector')}</h2>
    <p className="muted">{t('studio.noSelection')}</p>
  </aside>;

  const config: FlowNode['config'] = node.data.config ?? {};
  const setConfig = (patch: Partial<FlowNode['config']>) => onChange({ config: { ...config, ...patch } });

  return (
    <aside className="panel stack" aria-labelledby="inspector-title">
      <h2 id="inspector-title" style={{ fontSize: '1rem' }}>{t('studio.inspector')}</h2>
      <div className="field"><label htmlFor="node-label">{t('studio.nodeLabel')}</label>
        <input id="node-label" value={node.data.label} onChange={(e) => onChange({ label: e.target.value })} /></div>
      {(node.data.kind === 'model' || node.data.kind === 'fallback') && (
        <div className="field"><label htmlFor="node-model">{t('studio.model')}</label>
          <select id="node-model" value={config.modelId ?? ''} onChange={(e) => {
            const modelId = e.target.value as ModelId;
            setConfig({ modelId });
            onChange({ detail: modelId });
          }}>
            {modelIds.map((id) => <option key={id} value={id}>{id}</option>)}
          </select></div>
      )}
      {node.data.kind === 'guard' && (
        <div className="field"><label htmlFor="node-prompt">{t('studio.prompt')}</label>
          <textarea id="node-prompt" value={config.prompt ?? ''} onChange={(e) => setConfig({ prompt: e.target.value })} /></div>
      )}
      {(node.data.kind === 'model' || node.data.kind === 'fallback') && (
        <div className="field"><label htmlFor="node-timeout">{t('studio.timeout')}</label>
          <input id="node-timeout" type="number" min={100} value={config.timeoutMs ?? 3000}
            onChange={(e) => setConfig({ timeoutMs: Number(e.target.value) })} /></div>
      )}
      {node.data.kind === 'router' && (
        <>
          <div className="field"><label htmlFor="node-threshold">{t('studio.threshold')}</label>
            <input id="node-threshold" type="number" min={0} value={config.threshold ?? 0}
              onChange={(e) => setConfig({ threshold: Number(e.target.value) })} /></div>
          <div className="field"><label htmlFor="node-route">{t('studio.route')}</label>
            <input id="node-route" value={config.route ?? ''} onChange={(e) => setConfig({ route: e.target.value })} /></div>
        </>
      )}
    </aside>
  );
}
