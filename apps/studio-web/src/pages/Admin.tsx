import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { CALO_MODELS, MODEL_IDS, type MarginReportResponse, type ModelId } from '@calo/core';
import { useI18n } from '../i18n/index.ts';
import { apiFetch, describeError } from '../lib/api.ts';

import { DivergingBars } from '../components/charts/DivergingBars.tsx';
import { SmallMultiples, type Series } from '../components/charts/SmallMultiples.tsx';
import { MultiLine } from '../components/charts/MultiLine.tsx';
type TabId = 'switchboard' | 'engine' | 'tenants' | 'margin';
const TABS: TabId[] = ['switchboard', 'engine', 'tenants', 'margin'];
type Range = 7 | 30 | 90;

interface DailyPoint {
  day: string;
  revenueMicroIdr: string;
  cogsMicroIdr: string;
}

interface MarginReport {
  generatedAt: string;
  totalEscrowMicroIdr: string;
  grossRevenueMicroIdr: string;
  upstreamCostMicroIdr: string;
  models: MarginReportResponse['models'];
  daily?: DailyPoint[];
}

interface UsageLogItem {
  prompt_tokens: number;
  completion_tokens: number;
  billed_micro_idr: number;
  cost_micro_idr: number;
  created_at: string;
}

/** Groups usage logs into a daily trend; falls back when /api/admin/margin omits daily[]. */
function aggregateDaily(items: UsageLogItem[], days?: number): DailyPoint[] {
  const cutoff = days === undefined ? undefined : Date.now() - days * 86_400_000;
  const byDay = new Map<string, { revenue: number; cogs: number }>();
  for (const item of items) {
    if (cutoff !== undefined && Date.parse(item.created_at) < cutoff) continue;
    const day = item.created_at.slice(0, 10);
    const current = byDay.get(day) ?? { revenue: 0, cogs: 0 };
    current.revenue += item.billed_micro_idr;
    current.cogs += item.cost_micro_idr;
    byDay.set(day, current);
  }
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, totals]) => ({
    day,
    revenueMicroIdr: String(totals.revenue),
    cogsMicroIdr: String(totals.cogs),
  }));
}

interface RouteRow {
  modelId: ModelId;
  primaryRoute: string;
  fallbackRoutes: string[];
  retailInputMicroIdrPerMillion: string;
  retailOutputMicroIdrPerMillion: string;
  cogsInputMicroIdrPerMillion: string;
  cogsOutputMicroIdrPerMillion: string;
  enabled: boolean;
}

interface AdminModelRow {
  modelId: ModelId;
  enabled: boolean;
  primaryRoute: string;
  fallbackRoutes: string[];
  retailInputMicroIdrPerMillion: string;
  retailOutputMicroIdrPerMillion: string;
  cogsInputMicroIdrPerMillion: string;
  cogsOutputMicroIdrPerMillion: string;
}

interface TenantRow {
  id: string;
  email: string;
  tier: string;
  balance_micro_idr: number;
  overdraft_flagged: number;
  role?: string;
  created_at?: string;
}

interface Tenant {
  id: string;
  email: string;
  tier: string;
  balanceMicroIdr: number;
  overdraftFlagged: boolean;
}

function defaultRoutes(): RouteRow[] {
  return MODEL_IDS.map((modelId) => {
    const model = CALO_MODELS[modelId];
    return {
      modelId, primaryRoute: `route-${modelId}`, fallbackRoutes: [],
      retailInputMicroIdrPerMillion: model.retailInputMicroIdrPerMillion.toString(),
      retailOutputMicroIdrPerMillion: model.retailOutputMicroIdrPerMillion.toString(),
      cogsInputMicroIdrPerMillion: model.cogsInputMicroIdrPerMillion.toString(),
      cogsOutputMicroIdrPerMillion: model.cogsOutputMicroIdrPerMillion.toString(),
      enabled: true,
    };
  });
}

function Switchboard(): React.JSX.Element {
  const { t } = useI18n();
  const [routes, setRoutes] = useState<RouteRow[]>(defaultRoutes);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const load = useCallback(() => {
    void apiFetch<AdminModelRow[]>('/admin/models').then((rows) => {
      if (Array.isArray(rows) && rows.length > 0) {
        setRoutes(rows.map((row) => ({
          modelId: row.modelId,
          primaryRoute: row.primaryRoute,
          fallbackRoutes: row.fallbackRoutes,
          retailInputMicroIdrPerMillion: row.retailInputMicroIdrPerMillion,
          retailOutputMicroIdrPerMillion: row.retailOutputMicroIdrPerMillion,
          cogsInputMicroIdrPerMillion: row.cogsInputMicroIdrPerMillion,
          cogsOutputMicroIdrPerMillion: row.cogsOutputMicroIdrPerMillion,
          enabled: row.enabled,
        })));
      }
    }).catch(() => { /* defaults stay visible */ });
  }, []);
  useEffect(load, [load]);
  const patch = (id: ModelId, changes: Partial<RouteRow>) =>
    setRoutes((current) => current.map((row) => row.modelId === id ? { ...row, ...changes } : row));

  return (
    <section aria-labelledby="switchboard-title" className="stack">
      <h2 id="switchboard-title" style={{ fontSize: '1.2rem' }}>{t('admin.switchTitle')}</h2>
      <p className="muted">{t('admin.switchHint')}</p>
      <div style={{ overflowX: 'auto' }}>
        <table className="data-table">
          <caption className="sr-only">{t('admin.switchTitle')}</caption>
          <thead><tr><th scope="col">{t('admin.colAlias')}</th><th scope="col">{t('admin.colTarget')}</th>
            <th scope="col">{t('admin.colFallback')}</th><th scope="col">{t('admin.colRetail')}</th>
            <th scope="col">{t('admin.colCogs')}</th><th scope="col">{t('admin.colEnabled')}</th></tr></thead>
          <tbody>{routes.map((row) => (
            <tr key={row.modelId}>
              <th scope="row" className="mono voltar">{row.modelId}</th>
              <td><input aria-label={`${t('admin.colTarget')} ${row.modelId}`} className="mono" value={row.primaryRoute}
                onChange={(e) => patch(row.modelId, { primaryRoute: e.target.value })} /></td>
              <td><input aria-label={`${t('admin.colFallback')} ${row.modelId}`} className="mono"
                value={row.fallbackRoutes.join(',')} onChange={(e) => patch(row.modelId, {
                  fallbackRoutes: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                })} /></td>
              {(['retailInputMicroIdrPerMillion', 'retailOutputMicroIdrPerMillion',
                'cogsInputMicroIdrPerMillion', 'cogsOutputMicroIdrPerMillion'] as const).map((field) => (
                <td key={field}><input aria-label={`${field} ${row.modelId}`} className="mono tabular" type="number" min={0}
                  value={row[field]} onChange={(e) => patch(row.modelId, { [field]: e.target.value })} /></td>
              ))}
              <td><input type="checkbox" aria-label={`${t('admin.colEnabled')} ${row.modelId}`}
                checked={row.enabled} onChange={(e) => patch(row.modelId, { enabled: e.target.checked })} /></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className="row">
        <button type="button" className="btn btn-primary" onClick={() => {
          void Promise.all(routes.map((route) =>
            apiFetch('/admin/models', { method: 'PUT', body: JSON.stringify(route) })))
            .then(() => { setSaved(true); setError(''); })
            .catch((cause) => setError(describeError(cause, (key, params) => t(key, params))));
        }}>{t('studio.save')}</button>
        {saved && <span className="ok-text" role="status">{t('flows.saved')}</span>}
        <span role="alert" className="error-text">{error}</span>
      </div>
    </section>
  );
}

function EngineConfig(): React.JSX.Element {
  const { t } = useI18n();
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = {
      engineBaseUrl: String(form.get('engineBaseUrl') ?? ''),
      timeoutMs: Number(form.get('timeoutMs') ?? 5000),
      maxRetries: Number(form.get('maxRetries') ?? 1),
    };
    setError(''); setSaved(false);
    try {
      const test = await apiFetch<{ ok: boolean; latencyMs: number }>('/admin/engine/test', { method: 'POST' });
      setResult(t('admin.engineResult', { status: test.ok ? 'OK' : 'FAIL', latency: test.latencyMs }));
      await apiFetch('/admin/engine/config', { method: 'PUT', body: JSON.stringify(payload) });
      setSaved(true);
    } catch (cause) { setError(describeError(cause, (key, params) => t(key, params))); }
  };
  return (
    <section aria-labelledby="engine-title" className="stack">
      <h2 id="engine-title" style={{ fontSize: '1.2rem' }}>{t('admin.engineTitle')}</h2>
      <p className="muted">{t('admin.engineHint')}</p>
      <form className="panel stack" onSubmit={(event) => void submit(event)}>
        <div className="field"><label htmlFor="engine-url">{t('admin.engineUrl')}</label>
          <input id="engine-url" name="engineBaseUrl" type="url" placeholder="https://…" required /></div>
        <div className="grid-2">
          <div className="field"><label htmlFor="engine-timeout">{t('admin.engineTimeout')}</label>
            <input id="engine-timeout" name="timeoutMs" type="number" min={100} defaultValue={5000} /></div>
          <div className="field"><label htmlFor="engine-retries">{t('admin.engineRetries')}</label>
            <input id="engine-retries" name="maxRetries" type="number" min={0} max={5} defaultValue={1} /></div>
        </div>
        <p className="muted" style={{ fontSize: '.75rem' }}>{t('admin.engineSecretNote')}</p>
        <div className="row">
          <button type="submit" className="btn btn-primary">{t('admin.engineSave')}</button>
          <span role="status" className="ok-text">{result}</span>
          {saved && <span className="ok-text">{t('flows.saved')}</span>}
        </div>
        <span role="alert" className="error-text">{error}</span>
      </form>
    </section>
  );
}

function Tenants(): React.JSX.Element {
  const { t } = useI18n();
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(() => {
  void apiFetch<TenantRow[]>('/admin/tenants').then((rows) => setTenants(rows.map((row) => ({
      id: row.id,
      email: row.email,
      tier: row.tier,
      balanceMicroIdr: row.balance_micro_idr,
      overdraftFlagged: Boolean(row.overdraft_flagged),
    })))).catch(() => setTenants([]));
  }, []);
  useEffect(load, [load]);
  const setTier = async (tenant: Tenant, tier: string) => {
    try {
      await apiFetch(`/admin/tenants/${encodeURIComponent(tenant.id)}/status`, {
        method: 'PUT', body: JSON.stringify({ tier }),
      });
      load();
    } catch (cause) { setError(describeError(cause, (key, params) => t(key, params))); }
  };
  return (
    <section aria-labelledby="tenants-title" className="stack">
      <h2 id="tenants-title" style={{ fontSize: '1.2rem' }}>{t('admin.tenantTitle')}</h2>
      <p className="muted">{t('admin.tenantHint')}</p>
      <p role="alert" className="error-text">{error}</p>
      {tenants.length === 0 ? <p className="muted">{t('admin.noTenants')}</p> : (
        <table className="data-table">
          <caption className="sr-only">{t('admin.tenantTitle')}</caption>
          <thead><tr><th scope="col">{t('auth.email')}</th><th scope="col">{t('console.tier')}</th><th scope="col" /></tr></thead>
          <tbody>{tenants.map((tenant) => (
            <tr key={tenant.id}><th scope="row">{tenant.email}</th>
              <td>
                {tenant.overdraftFlagged && <span className="badge badge-hazard">{t('admin.overdraft')}</span>}
                <select aria-label={`${t('console.tier')} ${tenant.email}`} className="btn" value={tenant.tier}
                  onChange={(e) => void setTier(tenant, e.target.value)}>
                  {(['PENGANGGURAN', 'HUSTLER', 'SULTAN', 'SINDIKAT'] as const).map((tier) => (
                    <option key={tier} value={tier}>{tier}</option>
                  ))}
                </select>
              </td></tr>
          ))}</tbody>
        </table>
      )}
    </section>
  );
}

function microToIdr(value: string): number {
  return Number(BigInt(value) / 1_000_000n);
}

function MarginRadar(): React.JSX.Element {
  const { t } = useI18n();
  const [range, setRange] = useState<Range>(30);
  const [report, setReport] = useState<MarginReport | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      apiFetch<MarginReport>(`/admin/margin?days=${range}`, { signal: controller.signal }),
      apiFetch<{ items: UsageLogItem[] }>('/usage', { signal: controller.signal }),
    ]).then(([margin, usage]) => {
      setReport(margin.daily && margin.daily.length > 0 ? margin
        : { ...margin, daily: aggregateDaily(usage.items, range) });
    }).catch(() => setReport(null));
    return () => controller.abort();
  }, [range]);

  const rows = report?.models ?? [];
  const escrow = microToIdr(report?.totalEscrowMicroIdr ?? '0');
  const revenue = microToIdr(report?.grossRevenueMicroIdr ?? '0');
  const cogs = microToIdr(report?.upstreamCostMicroIdr ?? '0');
  const gross = revenue > 0 ? (revenue - cogs) / revenue * 100 : 0;
  const modelIds = rows.map((row) => row.modelId);
  const idrFormatter2 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
  const money = (value: number) => `Rp ${idrFormatter2.format(value)}`;

  return (
    <section aria-labelledby="margin-title" className="stack">
      <h2 id="margin-title" style={{ fontSize: '1.2rem' }}>{t('admin.marginTitle')}</h2>
      <p className="muted">{t('admin.marginHint')}</p>
      <div className="row" role="group" aria-label={t('admin.range')}>
        {([7, 30, 90] as Range[]).map((days) => (
          <button key={days} type="button" className="btn" aria-pressed={range === days}
            onClick={() => setRange(days)}>{t(`admin.range${days}`)}</button>
        ))}
      </div>
      <div className="panel stack">
        <span className="eyebrow">{t('admin.grossMargin')}</span>
        <strong className="mono voltar tabular" style={{ fontSize: 'clamp(2.4rem, 7vw, 4rem)' }}>
          {gross.toFixed(1)}%
        </strong>
      </div>
      <div className="grid-3">
        {([[t('admin.escrow'), escrow], [t('admin.revenue'), revenue], [t('admin.cogs'), cogs]] as const)
          .map(([label, value]) => (
            <div key={label} className="panel stack">
              <span className="eyebrow">{label}</span>
              <strong className="mono tabular" style={{ fontSize: '1.2rem' }}>{money(value)}</strong>
            </div>
          ))}
      </div>
      {rows.length === 0 ? <p className="muted">{t('admin.noMargin')}</p> : (
        <>
          <DivergingBars
            title={t('admin.marginByModel')} hint={t('admin.marginByModelHint')}
            data={rows.map((row) => ({
              label: row.modelId, value: row.marginPercent,
              formatted: `${row.marginPercent.toFixed(1)}%`,
            }))}
          />
          <SmallMultiples
            title={t('admin.revenueCogs')} hint={t('admin.revenueCogsHint')}
            categories={modelIds}
            series={[
              { key: 'revenue', label: t('admin.seriesRevenue'), values: rows.map((r) => microToIdr(r.revenueMicroIdr)), formatted: money },
              { key: 'cogs', label: t('admin.seriesCogs'), values: rows.map((r) => microToIdr(r.cogsMicroIdr)), formatted: money },
            ] satisfies Series[]}
          />
          {report?.daily && report.daily.length > 0 && (
            <MultiLine
              title={t('admin.trend')} hint={t('admin.trendHint')}
              categories={report.daily.map((point) => point.day)}
              series={[
                { key: 'revenue', label: t('admin.seriesRevenue'),
                  values: report.daily.map((p) => microToIdr(p.revenueMicroIdr)), formatted: money },
                { key: 'cogs', label: t('admin.seriesCogs'),
                  values: report.daily.map((p) => microToIdr(p.cogsMicroIdr)), formatted: money },
              ] satisfies Series[]}
            />
          )}
        </>
      )}
    </section>
  );
}

export function Admin(): React.JSX.Element {
  const { t } = useI18n();
  const [tab, setTab] = useState<TabId>('switchboard');
  const tablistId = useId();
  const refs = useRef<Record<TabId, HTMLButtonElement | null>>({
    switchboard: null, engine: null, tenants: null, margin: null,
  });
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (direction === 0) return;
    event.preventDefault();
    const next = TABS[(TABS.indexOf(tab) + direction + TABS.length) % TABS.length];
    if (next) { setTab(next); refs.current[next]?.focus(); }
  };
  return (
    <div className="stack">
      <p className="eyebrow">CALO // ADMIN</p>
      <h1>{t('admin.h1')}</h1>
      <div role="tablist" aria-label={t('admin.h1')} aria-orientation="horizontal" className="tabs">
        {TABS.map((id) => (
          <button key={id} ref={(el) => { refs.current[id] = el; }} type="button" role="tab" className="tab"
            id={`${tablistId}-${id}`} aria-controls={`${tablistId}-panel-${id}`}
            aria-selected={tab === id} tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)} onKeyDown={onKeyDown}>{t(`admin.tab${id[0]!.toUpperCase()}${id.slice(1)}`)}</button>
        ))}
      </div>
      <div role="tabpanel" id={`${tablistId}-panel-${tab}`} aria-labelledby={`${tablistId}-${tab}`} tabIndex={0}>
        {tab === 'switchboard' && <Switchboard />}
        {tab === 'engine' && <EngineConfig />}
        {tab === 'tenants' && <Tenants />}
        {tab === 'margin' && <MarginRadar />}
      </div>
    </div>
  );
}
