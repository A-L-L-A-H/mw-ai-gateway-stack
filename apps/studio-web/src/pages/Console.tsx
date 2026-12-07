import { useEffect, useState } from 'react';
import { Link } from '../lib/router.tsx';
import { useI18n } from '../i18n/index.ts';
import { useSession } from '../session/SessionProvider.tsx';
import { formatIdr } from '../components/format.ts';
import { apiFetch } from '../lib/api.ts';
import { TIER_CONFIG, type TierId } from '@calo/core';

interface LedgerSummary {
  balance_micro_idr: number;
  promo_credit_micro_idr: number;
}

interface UsageItem {
  prompt_tokens: number;
  completion_tokens: number;
  billed_micro_idr: number;
  model_id: string;
  route_alias: string | null;
  fallback_attempts: number;
  latency_ms: number;
  created_at: string;
}

interface ConsoleData {
  balanceMicroIdr: string;
  promoMicroIdr: string;
  tier: TierId;
  usage?: { tokens: number; costMicroIdr: string; requests: number };
}

export function Console(): React.JSX.Element {
  const { t } = useI18n();
  const { user } = useSession();
  const [data, setData] = useState<ConsoleData | null>(null);
  const [usageItems, setUsageItems] = useState<UsageItem[]>([]);
  const [usagePage, setUsagePage] = useState(0);
  const usageLimit = 20;

  useEffect(() => {
    if (!user) { setData(null); setUsageItems([]); return; }
    const controller = new AbortController();
    void Promise.all([
      apiFetch<LedgerSummary>('/billing/ledger', { signal: controller.signal }),
      apiFetch<{ items: UsageItem[] }>(`/usage?limit=${usageLimit}&offset=${usagePage * usageLimit}`, { signal: controller.signal }),
    ]).then(([ledger, usage]) => {
      const tokens = usage.items.reduce((sum, item) => sum + item.prompt_tokens + item.completion_tokens, 0);
      const cost = usage.items.reduce((sum, item) => sum + item.billed_micro_idr, 0);
      setData({
        balanceMicroIdr: String(ledger.balance_micro_idr),
        promoMicroIdr: String(ledger.promo_credit_micro_idr),
        tier: user.tier,
        usage: { tokens, costMicroIdr: String(cost), requests: usage.items.length },
      });
      setUsageItems(usage.items);
    }).catch(() => { setData(null); setUsageItems([]); });
    return () => controller.abort();
  }, [user, usagePage]);

  const tier = data?.tier ?? (user?.tier as TierId | undefined) ?? 'PENGANGGURAN';
  const config = TIER_CONFIG[tier];
  const toIdr = (micro: string | undefined): string => formatIdr(Number(BigInt(micro ?? '0') / 1_000_000n));

  return (
    <div className="stack">
      <p className="eyebrow">CALO // CONSOLE</p>
      <h1>{t('console.h1')}</h1>
      {user ? (
        <>
          <p className="muted">{t('console.welcome', { email: user.email })}</p>
          <div className="grid-3">
            <div className="panel stack">
              <span className="eyebrow">{t('console.cash')}</span>
              <strong className="mono voltar" style={{ fontSize: '1.7rem' }}>{toIdr(data?.balanceMicroIdr)}</strong>
              <span className="eyebrow">{t('console.promo')}: {toIdr(data?.promoMicroIdr)}</span>
            </div>
            <div className="panel stack">
              <span className="eyebrow">{t('console.tier')}</span>
              <strong className="mono" style={{ fontSize: '1.4rem' }}>{tier}</strong>
              <span className="muted" style={{ fontSize: '.78rem' }}>
                {t('console.tierHint', { rpm: config.rpm, keys: config.maxKeys, flows: Number.isFinite(config.maxFlows) ? config.maxFlows : '∞' })}
              </span>
            </div>
            <div className="panel stack">
              <span className="eyebrow">{t('console.usage')}</span>
              {data?.usage ? (
                <>
                  <strong className="mono tabular">{data.usage.tokens.toLocaleString('id-ID')} {t('console.tokens')}</strong>
                  <span className="muted">{t('console.requests')}: {data.usage.requests} · {t('console.spend')}: {toIdr(data.usage.costMicroIdr)}</span>
                </>
              ) : <span className="muted">{t('console.noData')}</span>}
            </div>
          </div>
          <section aria-labelledby="usage-title" className="stack">
            <h2 id="usage-title" style={{ fontSize: '1rem' }}>{t('console.recentUsage')}</h2>
            {usageItems.length === 0 ? <p className="muted">{t('console.noData')}</p> : (
              <table className="data-table">
                <thead><tr>
                  <th scope="col">{t('console.colTime')}</th>
                  <th scope="col">{t('console.colModel')}</th>
                  <th scope="col">{t('console.colFlow')}</th>
                  <th scope="col">{t('console.colTokens')}</th>
                  <th scope="col">{t('console.colCost')}</th>
                  <th scope="col">{t('console.colFallbacks')}</th>
                  <th scope="col">{t('console.colLatency')}</th>
                </tr></thead>
                <tbody>{usageItems.map((item, idx) => (
                  <tr key={idx}><td className="mono">{item.created_at}</td>
                    <td className="mono">{item.model_id}</td>
                    <td className="mono">{item.route_alias ?? '—'}</td>
                    <td className="mono tabular">{item.prompt_tokens + item.completion_tokens}</td>
                    <td className="mono tabular">{toIdr(String(item.billed_micro_idr))}</td>
                    <td className="mono">{item.fallback_attempts}</td>
                    <td className="mono">{item.latency_ms} ms</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
            <div className="row">
              {usagePage > 0 && <button type="button" className="btn" onClick={() => setUsagePage(p => p - 1)}>{t('console.prevPage')}</button>}
              <span className="muted" style={{ flex: 1, textAlign: 'center' }}>{t('console.page', { page: usagePage + 1 })}</span>
              <button type="button" className="btn" onClick={() => setUsagePage(p => p + 1)}>{t('console.nextPage')}</button>
            </div>
          </section>
          <section aria-labelledby="quick-title" className="stack">
            <h2 id="quick-title" style={{ fontSize: '1.2rem' }}>{t('console.quick')}</h2>
            <div className="row">
              <Link className="btn" to="/keys">{t('console.quickKeys')}</Link>
              <Link className="btn" to="/playground">{t('console.quickPlay')}</Link>
              <Link className="btn" to="/flows">{t('console.quickFlows')}</Link>
              <Link className="btn btn-primary" to="/billing">{t('console.quickTopup')}</Link>
            </div>
          </section>
        </>
      ) : <p className="muted"><Link to="/auth">{t('auth.login')}</Link></p>}
    </div>
  );
}
