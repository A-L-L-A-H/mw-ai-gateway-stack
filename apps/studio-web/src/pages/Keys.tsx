import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useI18n } from '../i18n/index.ts';
import { apiFetch, describeError } from '../lib/api.ts';
import { CopyButton } from '../components/CopyButton.tsx';
import { Dialog } from '../components/Dialog.tsx';

/** Backend /api/keys returns snake_case; mapped to ApiKeySummary at the boundary. */
interface KeyRow {
  id: string;
  label: string;
  prefix: string;
  display_last4: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  banned: number;
}

interface KeyItem {
  id: string;
  label: string;
  prefix: string;
  displayLast4: string;
  createdAt: string;
  lastUsedAt: string | null;
  banned: number;
}

function mapKey(row: KeyRow): KeyItem {
  return {
    id: row.id,
    label: row.label,
    prefix: row.prefix,
    displayLast4: row.display_last4,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    banned: row.banned,
  };
}

export function Keys(): React.JSX.Element {
  const { t } = useI18n();
  const [keys, setKeys] = useState<KeyItem[]>([]);
  const [label, setLabel] = useState('');
  const [reveal, setReveal] = useState<string | null>(null);
  const [pending, setPending] = useState<KeyItem | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    void apiFetch<KeyRow[]>('/keys')
      .then((rows) => setKeys(rows.map(mapKey)))
      .catch((cause) => setError(describeError(cause, (key, params) => t(key, params))));
  }, [t]);
  useEffect(load, [load]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    try {
      const result = await apiFetch<{ key: string }>('/keys', { method: 'POST', body: JSON.stringify({ label }) });
      setReveal(result.key);
      setLabel('');
      load();
    } catch (cause) { setError(describeError(cause, (key, params) => t(key, params))); }
  };

  const revoke = async () => {
    if (!pending) return;
    try {
      await apiFetch(`/keys/${encodeURIComponent(pending.id)}`, { method: 'DELETE' });
      setPending(null);
      load();
    } catch (cause) { setError(describeError(cause, (key, params) => t(key, params))); }
  };

  return (
    <div className="stack">
      <p className="eyebrow">CALO // KEYS</p>
      <h1>{t('keys.h1')}</h1>
      <p className="muted">{t('keys.intro')}</p>
      <p role="alert" className="error-text">{error}</p>

      {reveal && (
        <section className="panel stack" aria-labelledby="reveal-title">
          <h2 id="reveal-title" style={{ fontSize: '1rem' }} className="hazardar">{t('keys.revealTitle')}</h2>
          <pre>{reveal}</pre>
          <p className="muted">{t('keys.revealHint')}</p>
          <div className="row"><CopyButton value={reveal} labelKey="keys.copy" copiedKey="keys.copied" />
            <button type="button" className="btn" onClick={() => setReveal(null)}>{t('studio.reset')}</button></div>
        </section>
      )}

      <form className="panel stack" onSubmit={(event) => void create(event)}>
        <h2 style={{ fontSize: '1rem' }}>{t('keys.create')}</h2>
        <div className="field"><label htmlFor="key-label">{t('keys.label')}</label>
          <input id="key-label" required maxLength={64} placeholder={t('keys.labelPlaceholder')}
            value={label} onChange={(e) => setLabel(e.target.value)} /></div>
        <div><button type="submit" className="btn btn-primary">{t('keys.createSubmit')}</button></div>
      </form>

      <section aria-labelledby="key-list-title" className="stack">
        <h2 id="key-list-title" style={{ fontSize: '1rem' }}>{t('keys.list')}</h2>
        <p className="muted">{t('keys.masked')}</p>
        {keys.length === 0 ? <p className="muted">{t('keys.empty')}</p> : (
          <table className="data-table">
            <caption className="sr-only">{t('keys.list')}</caption>
            <thead><tr><th scope="col">{t('keys.label')}</th><th scope="col">{t('keys.last4')}</th>
              <th scope="col">{t('keys.created')}</th><th scope="col">{t('keys.lastUsed')}</th><th scope="col" /></tr></thead>
            <tbody>{keys.map((key) => (
              <tr key={key.id}>
                <th scope="row">{key.label}</th>
                <td className="mono">•••• {key.displayLast4}</td>
                <td className="mono muted">{key.createdAt}</td>
                <td className="mono muted">{key.lastUsedAt ?? t('keys.never')}</td>
                <td><button type="button" className="btn" onClick={() => setPending(key)}>{t('keys.revoke')}</button></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>

      {pending && (
        <Dialog title={t('keys.revokeTitle')} onClose={() => setPending(null)}>
          <p>{t('keys.revokeBody')}</p>
          <div className="row">
            <button type="button" className="btn btn-hazard" onClick={() => void revoke()}>{t('keys.confirmRevoke')}</button>
            <button type="button" className="btn" onClick={() => setPending(null)}>{t('keys.cancel')}</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
