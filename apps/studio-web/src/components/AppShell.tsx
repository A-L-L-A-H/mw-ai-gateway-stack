import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, usePath } from '../lib/router.tsx';
import { Menu, X } from 'lucide-react';
import { useI18n, type Lang } from '../i18n/index.ts';
import { useSession } from '../session/SessionProvider.tsx';

function LangToggle(): React.JSX.Element {
  const { lang, setLang, t } = useI18n();
  const next: Lang = lang === 'id' ? 'en' : 'id';
  return (
    <button type="button" className="btn" aria-label={`${t('nav.toggleLang')}: ${next.toUpperCase()}`}
      onClick={() => setLang(next)}>
      {lang.toUpperCase()} / {next.toUpperCase()}
    </button>
  );
}

function navLinks(isAdmin: boolean): ReadonlyArray<readonly [string, string]> {
  return [
    ['/', 'nav.home'], ['/console', 'nav.console'], ['/keys', 'nav.keys'],
    ['/playground', 'nav.playground'], ['/billing', 'nav.billing'],
    ['/flows', 'nav.flows'], ['/studio', 'nav.studio'],
    ...(isAdmin ? [['/admin', 'nav.admin'] as const] : []),
  ];
}

export function SiteHeader(): React.JSX.Element {
  const { t } = useI18n();
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  const path = usePath();
  useEffect(() => setOpen(false), [path]);
  const links = navLinks(user?.role === 'ADMIN');
  return (
    <header style={{ borderBottom: '1px solid var(--color-line)', position: 'sticky', top: 0, background: 'var(--color-asphalt)', zIndex: 20 }}>
      <div className="shell row" style={{ justifyContent: 'space-between', paddingBlock: '.7rem' }}>
        <Link to="/" className="mono" style={{ color: 'var(--color-chalk)', textDecoration: 'none', fontWeight: 700, letterSpacing: '.14em' }}>
          CALO<span className="voltar">//</span>
        </Link>
        <nav aria-label={t('nav.menu')} className="row" style={{ gap: '.35rem' }}>
          {links.map(([to, key]) => (
            <NavLink key={to} to={to} className="btn" style={{ minHeight: 34, padding: '.35rem .55rem', fontSize: '.7rem' }}>
              {t(key)}
            </NavLink>
          ))}
        </nav>
        <div className="row" style={{ gap: '.4rem' }}>
          <span className="badge" aria-label={t('nav.session')}>
            {user ? `${t('nav.signedIn')} ${user.email}` : t('nav.guest')}
          </span>
          {user?.role === 'ADMIN' && <span className="badge badge-hazard">{t('nav.adminBadge')}</span>}
          <LangToggle />
          <button type="button" className="btn" aria-expanded={open} aria-controls="mobile-nav"
            onClick={() => setOpen(!open)}>
            {open ? <X size={16} aria-hidden="true" /> : <Menu size={16} aria-hidden="true" />}
            <span className="sr-only">{t('nav.menu')}</span>
          </button>
        </div>
      </div>
      <nav id="mobile-nav" aria-label={t('nav.menu')} hidden={!open}>
        <div className="shell stack" style={{ paddingBlock: '.5rem' }}>
          {links.map(([to, key]) => (
            <NavLink key={to} to={to} className="btn" onClick={() => setOpen(false)}>{t(key)}</NavLink>
          ))}
          <Link to="/auth" className="btn" onClick={() => setOpen(false)}>{t('nav.logout')} / {t('auth.login')}</Link>
        </div>
      </nav>
    </header>
  );
}

export function SiteFooter(): React.JSX.Element {
  const { t } = useI18n();
  return (
    <footer style={{ borderTop: '1px solid var(--color-line)', marginTop: 'auto' }}>
      <div className="shell row" style={{ justifyContent: 'space-between', paddingBlock: '1.5rem' }}>
        <span className="mono muted">{t('footer.rights')}</span>
        <span className="mono muted">{t('footer.uptime')}</span>
      </div>
    </footer>
  );
}

export function AppShell({ children }: { children: ReactNode }): React.JSX.Element {
  const { t } = useI18n();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <a className="skip-link" href="#main">{t('nav.skip')}</a>
      <SiteHeader />
      <main id="main" className="shell page" tabIndex={-1}>{children}</main>
      <SiteFooter />
    </div>
  );
}
