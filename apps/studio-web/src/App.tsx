import { Suspense, lazy, useEffect } from 'react';
import { AppShell } from './components/AppShell.tsx';
import { I18nProvider, useI18n } from './i18n/index.ts';
import { SessionProvider } from './session/SessionProvider.tsx';
import { Landing } from './pages/Landing.tsx';
import { Auth } from './pages/Auth.tsx';
import { Console } from './pages/Console.tsx';
import { Keys } from './pages/Keys.tsx';
import { Playground } from './pages/Playground.tsx';
import { Billing } from './pages/Billing.tsx';
import { Flows } from './pages/Flows.tsx';
import { usePath, useRouteFocus } from './lib/router.tsx';

// Route-code-splitting: heavy pages load on demand instead of in the first chunk.
const FlowStudio = lazy(() => import('./pages/FlowStudio.tsx').then((m) => ({ default: m.FlowStudio })));
const Admin = lazy(() => import('./pages/Admin.tsx').then((m) => ({ default: m.Admin })));

/** `/en` deep link: advertises English to crawlers and switches the UI language. */
function EnRoute(): React.JSX.Element {
  const { setLang } = useI18n();
  useEffect(() => { setLang('en'); }, [setLang]);
  return <Landing />;
}

const PAGES: Record<string, React.ComponentType> = {
  '/': Landing, '/en': EnRoute, '/auth': Auth, '/console': Console, '/keys': Keys,
  '/playground': Playground, '/billing': Billing, '/flows': Flows,
  '/studio': FlowStudio, '/admin': Admin,
};

function Router(): React.JSX.Element {
  const path = usePath();
  useRouteFocus(path);
  const Page = PAGES[path] ?? (() => <p className="muted">404</p>);
  return (
    <AppShell>
      <Suspense fallback={<p className="muted">…</p>}>
        <Page />
      </Suspense>
    </AppShell>
  );
}

export function App(): React.JSX.Element {
  return (
    <I18nProvider>
      <SessionProvider>
        <Router />
      </SessionProvider>
    </I18nProvider>
  );
}
