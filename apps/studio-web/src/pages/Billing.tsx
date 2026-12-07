import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { calculateTopupBreakdown, type PaymentMethod, type TopupBreakdown } from '@calo/core';
import { useI18n } from '../i18n/index.ts';
import { apiFetch, describeError } from '../lib/api.ts';
import { useSession } from '../session/SessionProvider.tsx';
import { formatIdr } from '../components/format.ts';

interface Invoice {
  invoiceId: string;
  status: 'PENDING' | 'PAID' | 'EXPIRED' | 'FAILED';
  amountIdr: number;
  netCreditedIdr: number;
  checkoutUrl?: string | undefined;
}

/** Backend invoice rows are snake_case; mapped to Invoice at the boundary. */
interface InvoiceRow {
  id: string;
  status: 'PENDING' | 'PAID' | 'EXPIRED' | 'FAILED';
  amount_idr: number;
  net_credited_micro_idr: number;
}

interface LedgerRow {
  id: string;
  createdAt: string;
  description: string;
  amountMicroIdr: string;
}

interface LedgerEntry {
  type: string;
  amount_micro_idr: number;
  created_at: string;
}

const METHODS: PaymentMethod[] = ['qris', 'dana', 'ovo', 'gopay', 'shopeepay', 'va'];
const MINIMUM: Record<PaymentMethod, number> = {
  qris: 10_000, dana: 15_000, ovo: 15_000, gopay: 15_000, shopeepay: 15_000, va: 50_000,
};

function mapInvoice(row: InvoiceRow, checkoutUrl?: string): Invoice {
  return {
    invoiceId: row.id,
    status: row.status,
    amountIdr: row.amount_idr,
    netCreditedIdr: Number(BigInt(row.net_credited_micro_idr) / 1_000_000n),
    checkoutUrl,
  };
}

export function Billing(): React.JSX.Element {
  const { t } = useI18n();
  const { user } = useSession();
  const [method, setMethod] = useState<PaymentMethod>('qris');
  const [amount, setAmount] = useState(10_000);
  const [breakdown, setBreakdown] = useState<TopupBreakdown | null>(null);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [error, setError] = useState('');
  const sandbox = import.meta.env.VITE_DEV_SANDBOX === 'true' && user?.role === 'ADMIN';

  const loadLedger = useCallback(() => {
    void apiFetch<{ entries: LedgerEntry[] }>('/billing/ledger').then((result) => {
      setLedger(result.entries.map((entry, index) => ({
        id: String(index),
        createdAt: entry.created_at,
        description: entry.type,
        amountMicroIdr: String(entry.amount_micro_idr),
      })));
    }).catch(() => setLedger([]));
  }, []);
  useEffect(loadLedger, [loadLedger]);

  useEffect(() => {
    try { setBreakdown(calculateTopupBreakdown(amount, method)); setError(''); }
    catch { setBreakdown(null); setError(t('billing.min', { amount: formatIdr(MINIMUM[method]) })); }
  }, [amount, method, t]);

  // Poll the invoice until it leaves PENDING; the webhook flips it to PAID.
  useEffect(() => {
    if (!invoice || invoice.status !== 'PENDING') return;
    const timer = setInterval(() => {
      void apiFetch<InvoiceRow>(`/billing/invoices/${encodeURIComponent(invoice.invoiceId)}`)
        .then((row) => {
          const next = mapInvoice(row, invoice.checkoutUrl);
          setInvoice(next);
          if (next.status !== 'PENDING') loadLedger();
        })
        .catch(() => { /* keep polling */ });
    }, 3000);
    return () => clearInterval(timer);
  }, [invoice, loadLedger]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    try {
      const result = await apiFetch<Invoice>('/billing/topup', {
        method: 'POST', body: JSON.stringify({ amountIdr: amount, method }),
      });
      setInvoice(result);
      loadLedger();
    } catch (cause) { setError(describeError(cause, (key, params) => t(key, params))); }
  };

  const runSandbox = async () => {
    setError('');
    try {
      const inv = await apiFetch<Invoice>('/billing/topup', {
        method: 'POST', body: JSON.stringify({ amountIdr: amount, method }),
      });
      await apiFetch('/billing/sandbox/confirm', { method: 'POST', body: JSON.stringify({ invoiceId: inv.invoiceId }) });
      setInvoice({ ...inv, status: 'PAID' });
      loadLedger();
    } catch (cause) { setError(describeError(cause, (key, params) => t(key, params))); }
  };

  return (
    <div className="stack">
      <p className="eyebrow">CALO // BILLING</p>
      <h1>{t('billing.h1')}</h1>
      <p className="muted">{t('billing.intro')}</p>

      {sandbox && (
        <section className="panel stack" aria-labelledby="sandbox-title" style={{ background: 'var(--color-hazard)', color: 'var(--color-asphalt)', borderColor: 'var(--color-asphalt)' }}>
          <h2 id="sandbox-title" style={{ fontSize: '1rem', color: 'var(--color-asphalt)' }}>{t('billing.sandbox')}</h2>
          <p style={{ color: 'var(--color-asphalt)' }}>{t('billing.sandboxWarn')}</p>
          <div><button type="button" className="btn" style={{ borderColor: 'var(--color-asphalt)', color: 'var(--color-asphalt)' }}
            onClick={() => void runSandbox()}>{t('billing.sandboxRun')}</button></div>
        </section>
      )}

      <form className="panel stack" onSubmit={(event) => void submit(event)}>
        <div className="field"><label htmlFor="topup-method">{t('billing.method')}</label>
          <select id="topup-method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {METHODS.map((item) => <option key={item} value={item}>{item.toUpperCase()}</option>)}
          </select></div>
        <div className="field"><label htmlFor="topup-amount">{t('billing.amount')}</label>
          <input id="topup-amount" type="number" min={MINIMUM[method]} step={1000} value={amount}
            onChange={(e) => setAmount(Number(e.target.value))} /></div>
        <p className="muted" style={{ fontSize: '.78rem' }}>
          {method === 'qris' ? t('billing.qrisNote') : method === 'va' ? t('billing.vaNote') : t('billing.walletNote')}
        </p>
        {breakdown && (
          <dl className="mono grid-3" style={{ margin: 0 }}>
            <div><dt className="muted">{t('billing.mdr')}</dt><dd>{formatIdr(breakdown.mdrCostIdr)}</dd></div>
            <div><dt className="muted">{t('billing.fee')}</dt><dd>{formatIdr(breakdown.feePassedToCustomerIdr)}</dd></div>
            <div><dt className="muted">{t('billing.credited')}</dt><dd className="voltar">{formatIdr(breakdown.netCreditedIdr)}</dd></div>
          </dl>
        )}
        <p role="alert" className="error-text">{error}</p>
        <div><button type="submit" className="btn btn-primary" disabled={!breakdown}>{t('billing.submit')}</button></div>
      </form>

      {invoice && (
        <section className="panel stack" aria-labelledby="invoice-title">
          <h2 id="invoice-title" style={{ fontSize: '1rem' }}>{t('billing.invoice', { id: invoice.invoiceId })}</h2>
          <span className={`badge ${invoice.status === 'PENDING' ? 'badge-volt' : ''}`}>{t(`billing.${invoice.status.toLowerCase()}`)}</span>
          <p className="mono">{formatIdr(invoice.amountIdr)} → {formatIdr(invoice.netCreditedIdr)}</p>
          {invoice.status === 'PENDING' && (
            invoice.checkoutUrl ? (
              <div>
                <a className="btn btn-primary" href={invoice.checkoutUrl} target="_blank" rel="noopener noreferrer">
                  {t('billing.checkout')}
                </a>
                <p className="muted" style={{ fontSize: '.78rem' }}>{t('billing.checkoutLive')}</p>
              </div>
            ) : <p className="muted" style={{ fontSize: '.78rem' }}>{t('billing.checkoutPending')}</p>
          )}
          {invoice.status === 'FAILED' && <p className="error-text">{t('billing.checkoutFailed')}</p>}
        </section>
      )}

      <section aria-labelledby="ledger-title" className="stack">
        <h2 id="ledger-title" style={{ fontSize: '1rem' }}>{t('billing.ledger')}</h2>
        {ledger.length === 0 ? <p className="muted">{t('billing.empty')}</p> : (
          <table className="data-table">
            <caption className="sr-only">{t('billing.ledger')}</caption>
            <thead><tr><th scope="col">{t('billing.colDate')}</th><th scope="col">{t('billing.colDesc')}</th>
              <th scope="col">{t('billing.colAmount')}</th></tr></thead>
            <tbody>{ledger.map((row) => (
              <tr key={row.id}><td className="mono">{row.createdAt}</td><td>{row.description}</td>
                <td className="mono tabular">{formatIdr(Number(BigInt(row.amountMicroIdr) / 1_000_000n))}</td></tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </div>
  );
}
