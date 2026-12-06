import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/index.ts';
import { CopyButton } from '../components/CopyButton.tsx';
import { FleetStrip } from '../components/FleetStrip.tsx';
import { EDGE_API_BASE } from '../lib/api.ts';
import { Link } from '../lib/router.tsx';

const SNIPPETS = {
  cURL: `curl ${EDGE_API_BASE}/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer calo_live_sk_12345678" \\
  -d '{"model":"calo-preman","messages":[{"role":"user","content":"Bikin rekap orderan toko pake Python."}]}'`,
  Python: `from openai import OpenAI

client = OpenAI(
    base_url="${EDGE_API_BASE}",
    api_key="calo_live_sk_12345678",
)
response = client.chat.completions.create(
    model="calo-tuyul",
    messages=[{"role": "user", "content": "Halo CALO!"}],
)
print(response.choices[0].message.content)`,
  Node: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${EDGE_API_BASE}",
  apiKey: "calo_live_sk_12345678",
});
const result = await client.chat.completions.create({
  model: "calo-kilat",
  messages: [{ role: "user", content: "Halo CALO!" }],
});
console.log(result.choices[0]?.message?.content);`,
} as const;

type SnippetLang = keyof typeof SNIPPETS;

export function Landing(): React.JSX.Element {
  const { t } = useI18n();
  const [snippet, setSnippet] = useState<SnippetLang>('cURL');
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setStep((current) => (current + 1) % 5), 2000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="stack" style={{ gap: '3rem' }}>
      <section className="hero-grid" aria-labelledby="hero-title">
        <div className="stack">
          <p className="eyebrow">{t('landing.kicker')}</p>
          <h1 id="hero-title">{t('landing.h1')}</h1>
          <p>{t('landing.hero1')}</p>
          <p>{t('landing.hero2')}</p>
          <p className="voltar" style={{ fontWeight: 500 }}>{t('landing.hero3')}</p>
          <div className="row">
            <Link to="/auth" className="btn btn-primary">{t('landing.ctaPrimary')}</Link>
            <a href={`${EDGE_API_BASE.replace(/\/v1$/, '')}/docs`} className="btn">{t('landing.ctaSecondary')}</a>
          </div>
        </div>
        <aside className="panel stack" aria-labelledby="manifesto-title">
          <p className="eyebrow" id="manifesto-title">{t('landing.manifestoTitle')}</p>
          <p className="mono muted">{t('landing.manifesto')}</p>
          <hr className="rule" />
          <ul className="mono voltar" style={{ paddingLeft: '1.1rem', margin: 0 }}>
            {[0, 1, 2, 3].map((index) => <li key={index}>{t(`landing.slogans.${index}`)}</li>)}
          </ul>
        </aside>
      </section>

      <section aria-labelledby="strip-title" className="stack">
        <h2 id="strip-title" style={{ fontSize: '1.2rem' }}>{t('landing.stripTitle')}</h2>
        <div className="strip" aria-live="polite">
          {[0, 1, 2, 3, 4].map((index) => (
            <div key={index} className="strip-item" aria-current={step === index ? 'step' : undefined}>
              <strong>0{index + 1}</strong>{t(`landing.steps.${index}`)}
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="snippet-title" className="stack">
        <h2 id="snippet-title" style={{ fontSize: '1.2rem' }}>{t('landing.snippetTitle')}</h2>
        <p className="muted">{t('landing.snippetHint')}</p>
        <div role="tablist" aria-label={t('landing.snippetTitle')} className="snippet-tabs">
          {(Object.keys(SNIPPETS) as SnippetLang[]).map((lang) => (
            <button key={lang} type="button" role="tab" className="btn"
              aria-selected={snippet === lang} aria-controls="snippet-panel"
              onClick={() => setSnippet(lang)}>{lang}</button>
          ))}
        </div>
        <div id="snippet-panel" role="tabpanel" className="stack">
          <pre>{SNIPPETS[snippet]}</pre>
          <div><CopyButton value={SNIPPETS[snippet]} labelKey="landing.copy" copiedKey="landing.copied" /></div>
        </div>
      </section>

      <FleetStrip />
    </div>
  );
}
