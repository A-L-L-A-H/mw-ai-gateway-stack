import { useEffect, useState } from 'react';
import { CALO_MODELS, MODEL_IDS, type CaloModel, type ModelId } from '@calo/core';
import { useI18n } from '../i18n/index.ts';
import { EDGE_API_BASE } from '../lib/api.ts';
import { formatIdr } from './format.ts';

interface CatalogEntry {
  id: ModelId;
  titleId: string;
  titleEn: string;
  personaId: string;
  personaEn: string;
  speedTps: number;
}

function modelsFromApi(value: unknown): CatalogEntry[] | null {
  if (!value || typeof value !== 'object' || !('data' in value) || !Array.isArray((value as { data: unknown }).data)) return null;
  const rows = (value as { data: unknown[] }).data;
  if (rows.length < MODEL_IDS.length) return null;
  const valid = rows.every((row) => row && typeof row === 'object' &&
    typeof (row as { id?: unknown }).id === 'string' && MODEL_IDS.includes((row as { id: ModelId }).id));
  if (!valid) return null;
  return rows.map((row) => {
    const api = row as { id: ModelId; owned_by?: string; name?: string; description?: string };
    const local: CaloModel = CALO_MODELS[api.id];
    return {
      id: api.id,
      titleId: local.titleId,
      titleEn: local.titleEn,
      personaId: local.personaId ?? api.description ?? '',
      personaEn: local.personaEn ?? api.description ?? '',
      speedTps: local.speedTps,
    };
  });
}

function fallbackEntries(): CatalogEntry[] {
  return MODEL_IDS.map((id) => {
    const model = CALO_MODELS[id];
    return { id, titleId: model.titleId, titleEn: model.titleEn,
      personaId: model.personaId, personaEn: model.personaEn, speedTps: model.speedTps };
  });
}

export function FleetStrip(): React.JSX.Element {
  const { lang, t } = useI18n();
  const [entries, setEntries] = useState<CatalogEntry[]>(fallbackEntries);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`${EDGE_API_BASE}/models`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((body) => {
        const fromApi = modelsFromApi(body);
        if (fromApi) { setEntries(fromApi); setLive(true); }
      })
      .catch(() => { /* fallback catalog stays visible */ });
    return () => controller.abort();
  }, []);

  return (
    <section aria-labelledby="fleet-title" className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <p className="eyebrow">{t('landing.kicker')}</p>
          <h2 id="fleet-title">{t('landing.fleetTitle')}</h2>
          <p className="muted">{t('landing.fleetHint')}</p>
        </div>
        <span className={`badge ${live ? 'badge-volt' : ''}`}>
          {t(live ? 'landing.fleetLive' : 'landing.fleetFallback')}
        </span>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="data-table">
          <caption className="sr-only">{t('landing.fleetTitle')}</caption>
          <thead><tr>
            <th scope="col">{t('landing.colModel')}</th>
            <th scope="col">{t('landing.colPersona')}</th>
            <th scope="col">{t('landing.colSpeed')}</th>
            <th scope="col">{t('landing.colPrice')}</th>
            <th scope="col">{t('landing.colTier')}</th>
          </tr></thead>
          <tbody>
            {entries.map((entry) => {
              const model = CALO_MODELS[entry.id];
              const input = Number(model.retailInputMicroIdrPerMillion / 1_000_000n);
              const output = Number(model.retailOutputMicroIdrPerMillion / 1_000_000n);
              return (
                <tr key={entry.id}>
                  <th scope="row" className="mono voltar">{entry.id}</th>
                  <td>
                    <strong>{lang === 'id' ? entry.titleId : entry.titleEn}</strong><br />
                    <span className="muted">{lang === 'id' ? entry.personaId : entry.personaEn}</span>
                  </td>
                  <td className="mono tabular">{entry.speedTps}{t('landing.tps')}</td>
                  <td className="mono tabular">
                    {input === 0 && output === 0 ? t('landing.free')
                      : `${formatIdr(input)} / ${formatIdr(output)}${t('landing.perMillion')}`}
                  </td>
                  <td className="mono muted">{model.tier}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
