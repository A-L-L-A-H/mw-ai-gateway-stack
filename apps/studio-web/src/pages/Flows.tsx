import { useEffect, useCallback, useState } from 'react';
import { useI18n } from '../i18n/index.ts';
import { apiFetch, describeError } from '../lib/api.ts';
import { Link } from '../lib/router.tsx';
import { FLOW_PRESETS, type FlowGraph } from '@calo/core';

/** Backend /api/flows summary; `alias` is present but absent from FlowSummarySchema. */
interface FlowSummary {
  id: string;
  name: string;
  alias: string;
  updatedAt: string;
  nodeCount: number;
}

export function Flows(): React.JSX.Element {
  const { t } = useI18n();
  const [flows, setFlows] = useState<FlowSummary[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    void apiFetch<FlowSummary[]>('/flows').then(setFlows).catch((cause) =>
      setError(describeError(cause, (key, params) => t(key, params))));
  }, [t]);
  useEffect(load, [load]);

  const loadPreset = async (id: string) => {
    const preset = FLOW_PRESETS.find((item) => item.id === id);
    if (!preset) return;
    const graph: FlowGraph = preset.graph;
    try {
      await apiFetch('/flows', { method: 'POST', body: JSON.stringify({ name: preset.nameEn, graph }) });
      setError(''); load();
    } catch (cause) { setError(describeError(cause, (key, params) => t(key, params))); }
  };

  return (
    <div className="stack">
      <p className="eyebrow">CALO // FLOWS</p>
      <h1>{t('flows.h1')}</h1>
      <p className="muted">{t('flows.intro')}</p>
      <p role="alert" className="error-text">{error}</p>
      <section aria-labelledby="presets-title" className="stack">
        <h2 id="presets-title" style={{ fontSize: '1rem' }}>{t('flows.loadPreset')}</h2>
        <div className="row">
          {FLOW_PRESETS.map((preset) => (
            <button key={preset.id} type="button" className="btn"
              onClick={() => void loadPreset(preset.id)}>{preset.nameId}</button>
          ))}
        </div>
      </section>
      <section aria-labelledby="saved-title" className="stack">
        <h2 id="saved-title" style={{ fontSize: '1rem' }}>{t('flows.newFlow')}</h2>
        {flows.length === 0 ? <p className="muted">{t('flows.empty')}</p> : (
          <table className="data-table">
            <caption className="sr-only">{t('flows.h1')}</caption>
            <thead><tr><th scope="col">{t('studio.name')}</th><th scope="col">{t('studio.nodes')}</th>
              <th scope="col">{t('flows.updated')}</th><th scope="col" /></tr></thead>
            <tbody>{flows.map((flow) => (
              <tr key={flow.id}>
                <th scope="row">{flow.name}</th>
                <td className="mono">{t('flows.nodeCount', { count: flow.nodeCount })}</td>
                <td className="mono muted">{flow.updatedAt}</td>
                <td><Link className="btn" to={`/studio?flow=${encodeURIComponent(flow.id)}`}>{t('flows.edit')}</Link></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </div>
  );
}
