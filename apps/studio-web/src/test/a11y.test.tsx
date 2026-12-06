import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureAxe } from 'jest-axe';
import { cleanup, render } from '@testing-library/react';
import { AppShell } from '../components/AppShell.tsx';
import { I18nProvider } from '../i18n/index.ts';
import { SessionProvider } from '../session/SessionProvider.tsx';
import { Landing } from '../pages/Landing.tsx';
import { Auth } from '../pages/Auth.tsx';
import { Console } from '../pages/Console.tsx';
import { Billing } from '../pages/Billing.tsx';
import { Admin } from '../pages/Admin.tsx';

const axe = configureAxe({ rules: { region: { enabled: false } } });

function withProviders(ui: React.ReactNode): React.ReactElement {
  return <I18nProvider><SessionProvider><AppShell>{ui}</AppShell></SessionProvider></I18nProvider>;
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => null }));
  window.history.replaceState({}, '', '/');
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('page accessibility', () => {
  for (const [name, Component] of [
    ['Landing', Landing], ['Auth', Auth], ['Console', Console],
    ['Billing', Billing], ['Admin', Admin],
  ] as const) {
    it(`${name} has one h1, landmarks and no axe violations`, async () => {
      const { container } = render(withProviders(<Component />));
      expect(container.querySelectorAll('h1')).toHaveLength(1);
      expect(container.querySelector('main')).not.toBeNull();
      expect(container.querySelector('header')).not.toBeNull();
      expect(container.querySelector('footer')).not.toBeNull();
      const results = await axe(container);
      expect(results.violations).toEqual([]);
    });
  }
});
