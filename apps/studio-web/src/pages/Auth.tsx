import { useState, type FormEvent } from 'react';
import { useNavigate } from '../lib/router.tsx';
import { useI18n } from '../i18n/index.ts';
import { apiFetch, describeError } from '../lib/api.ts';
import { useSession } from '../session/SessionProvider.tsx';
import type { SessionUser } from '../lib/api.ts';

type Mode = 'login' | 'register' | 'bootstrap';

export function Auth(): React.JSX.Element {
  const { t } = useI18n();
  const { setUser, user, refresh } = useSession();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signature, setSignature] = useState('');
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    try {
      if (mode === 'bootstrap') {
        if (!signature.trim()) { setError(t('auth.bootstrapMissing')); return; }
        await apiFetch('/auth/bootstrap', {
          method: 'POST',
          headers: { 'X-Bootstrap-Signature': signature },
          body: JSON.stringify({ email, password }),
        });
        await refresh();
      } else {
        const result = await apiFetch<SessionUser | { user: SessionUser }>(
          `/auth/${mode === 'register' ? 'register' : 'login'}`,
          { method: 'POST', body: JSON.stringify({ email, password }) },
        );
        setUser('user' in result ? result.user : result);
      }
      navigate('/console');
    } catch (cause) {
      setError(describeError(cause, (key, params) => t(key, params)));
    }
  };

  const logout = async () => {
    await apiFetch('/auth/logout', { method: 'POST' });
    setUser(null);
  };

  return (
    <div className="stack" style={{ maxWidth: 520 }}>
      <p className="eyebrow">CALO // AUTH</p>
      <h1>{t('auth.h1')}</h1>
      <p className="muted">{t('auth.intro')}</p>
      {user ? (
        <div className="panel stack">
          <p className="mono">{t('auth.loggedInAs', { email: user.email })}</p>
          <button type="button" className="btn btn-hazard" onClick={() => void logout()}>{t('auth.logout')}</button>
        </div>
      ) : (
        <>
          <div role="tablist" aria-label={t('auth.h1')} className="tabs">
            {(['login', 'register', 'bootstrap'] as Mode[]).map((item) => (
              <button key={item} type="button" role="tab" className="tab" aria-selected={mode === item}
                onClick={() => { setMode(item); setError(''); }}>{t(`auth.${item}`)}</button>
            ))}
          </div>
          <form className="panel stack" onSubmit={(event) => void submit(event)}>
            {mode !== 'bootstrap' && (
              <>
                <div className="field"><label htmlFor="auth-email">{t('auth.email')}</label>
                  <input id="auth-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
                <div className="field"><label htmlFor="auth-password">{t('auth.password')}</label>
                  <input id="auth-password" type="password" required minLength={mode === 'register' ? 8 : 1}
                    value={password} onChange={(e) => setPassword(e.target.value)} />
                  {mode === 'register' && <span className="muted" style={{ fontSize: '.75rem' }}>{t('auth.registerHint')}</span>}
                </div>
              </>
            )}
            {mode === 'bootstrap' && (
              <>
                <p className="muted">{t('auth.bootstrapIntro')}</p>
                <div className="field"><label htmlFor="auth-email">{t('auth.email')}</label>
                  <input id="auth-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
                <div className="field"><label htmlFor="auth-password">{t('auth.password')}</label>
                  <input id="auth-password" type="password" required minLength={12} value={password}
                    onChange={(e) => setPassword(e.target.value)} /></div>
                <div className="field"><label htmlFor="auth-signature">{t('auth.signature')}</label>
                  <input id="auth-signature" required value={signature} onChange={(e) => setSignature(e.target.value)}
                    autoComplete="off" /></div>
              </>
            )}
            <p role="alert" className="error-text">{error}</p>
            <button type="submit" className="btn btn-primary">
              {t(mode === 'bootstrap' ? 'auth.bootstrapSubmit' : mode === 'register' ? 'auth.submitRegister' : 'auth.submitLogin')}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
