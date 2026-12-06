import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MODEL_IDS, type ModelId } from '@calo/core';
import { useI18n } from '../i18n/index.ts';
import { apiFetch, EDGE_API_BASE } from '../lib/api.ts';
import { useSession } from '../session/SessionProvider.tsx';
import { formatIdr } from '../components/format.ts';

interface BillingEvent {
  type: string;
  data?: Record<string, unknown>;
}

/** Brain-free token estimate; the ledger event is authoritative. */
function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function Playground(): React.JSX.Element {
  const { t } = useI18n();
  const { user } = useSession();
  const [model, setModel] = useState<ModelId>('calo-tuyul');
  const [prompt, setPrompt] = useState('');
  const [output, setOutput] = useState('');
  const [settled, setSettled] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const controller = useRef<AbortController | null>(null);
  /** Short-lived playground-scoped token, kept in memory only (never persisted). */
  const tokenRef = useRef<string | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  useEffect(() => {
    if (!user) { tokenRef.current = null; return; }
    void apiFetch<{ token: string }>('/auth/playground-token', { method: 'POST' })
      .then(({ token }) => { tokenRef.current = token; })
      .catch(() => { tokenRef.current = null; });
  }, [user]);

  const stop = () => { controller.current?.abort(); setRunning(false); };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    setError(''); setOutput(''); setSettled(null);
    if (!tokenRef.current) {
      try {
        tokenRef.current = (await apiFetch<{ token: string }>('/auth/playground-token', { method: 'POST' })).token;
      } catch { setError(t('playground.testFail')); return; }
    }
    controller.current = new AbortController();
    setRunning(true);
    try {
      const response = await fetch(`${EDGE_API_BASE}/chat/completions`, {
        method: 'POST', signal: controller.current.signal,
        headers: {
          'Content-Type': 'application/json',
          'X-Calo-Stream-Billing': '1',
          'X-Calo-Playground-Token': tokenRef.current,
        },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], stream: true }),
      });
      if (response.status === 401) {
        // Token rotated or expired; mint a fresh one and retry once.
        tokenRef.current = (await apiFetch<{ token: string }>('/auth/playground-token', { method: 'POST' })).token;
        const retry = await fetch(`${EDGE_API_BASE}/chat/completions`, {
          method: 'POST', signal: controller.current.signal,
          headers: {
            'Content-Type': 'application/json',
            'X-Calo-Stream-Billing': '1',
            'X-Calo-Playground-Token': tokenRef.current,
          },
          body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], stream: true }),
        });
        if (!retry.ok) throw new Error(`HTTP ${retry.status}`);
        await consumeStream(retry, setOutput, setSettled);
        setRunning(false);
        return;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await consumeStream(response, setOutput, setSettled);
      setRunning(false);
    } catch (cause) {
      if ((cause as Error).name !== 'AbortError') setError(t('playground.testFail'));
      setRunning(false);
    }
  };

  /** Reads the SSE stream, appending deltas and settling from billedMicroIdr. */
  async function consumeStream(
    response: Response,
    append: (chunk: string) => void,
    settle: (cost: string) => void,
  ): Promise<void> {
    const reader = response.body?.getReader();
    if (!reader) return;
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';
      for (const frame of frames) {
        const eventName = /^event:\s*(.+)$/m.exec(frame)?.[1]?.trim();
        const payload = /^data:\s*(.+)$/m.exec(frame)?.[1]?.trim();
        if (!payload || payload === '[DONE]') continue;
        let parsed: BillingEvent;
        try { parsed = JSON.parse(payload) as BillingEvent; } catch { continue; }
        if (eventName === 'calo_billing' || parsed.type === 'calo_billing') {
          const micro = parsed.data?.billedMicroIdr;
          if (typeof micro === 'number' || typeof micro === 'string') {
            settle(formatIdr(Number(BigInt(String(micro)) / 1_000_000n)));
          }
        } else {
          const delta = (parsed as { choices?: Array<{ delta?: { content?: string } }> })
            .choices?.[0]?.delta?.content;
          if (delta) append(delta);
        }
      }
    }
  }

  if (!user) return <div className="stack"><h1>{t('playground.h1')}</h1><p className="muted">{t('playground.needLogin')}</p></div>;

  return (
    <div className="stack">
      <p className="eyebrow">CALO // LIVE</p>
      <h1>{t('playground.h1')}</h1>
      <p className="muted">{t('playground.intro')}</p>
      <form className="panel stack" onSubmit={(event) => void send(event)}>
        <div className="field"><label htmlFor="pg-model">{t('playground.model')}</label>
          <select id="pg-model" value={model} onChange={(e) => setModel(e.target.value as ModelId)}>
            {MODEL_IDS.map((id) => <option key={id} value={id}>{id}</option>)}
          </select></div>
        <div className="field"><label htmlFor="pg-prompt">{t('playground.prompt')}</label>
          <textarea id="pg-prompt" required value={prompt} placeholder={t('playground.placeholder')}
            onChange={(e) => setPrompt(e.target.value)} /></div>
        <div className="row">
          <button type="submit" className="btn btn-primary" disabled={running}>{t('playground.send')}</button>
          <button type="button" className="btn" disabled={!running} onClick={stop}>{t('playground.cancel')}</button>
        </div>
      </form>
      <section className="panel stack" aria-live="polite" aria-label={t('playground.h1')}>
        <pre>{output}</pre>
        <p className="muted">{t('playground.streamNote')}</p>
        <div className="row">
          <span className="mono muted">{t('playground.estimate')}: {estimateTokens(prompt)} {t('playground.tokens')}</span>
          <span className="mono voltar">{settled ? `${t('playground.settled')}: ${settled}` : t('playground.pending')}</span>
        </div>
        <p role="alert" className="error-text">{error}</p>
      </section>
    </div>
  );
}
