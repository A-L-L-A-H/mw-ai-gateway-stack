import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ERROR_CODES, type ErrorEnvelope } from '@calo/core';
import { en } from './en.ts';
import { id, type Dictionary } from './id.ts';

export type Lang = 'id' | 'en';
const DICTS: Record<Lang, Dictionary> = { id, en };
const VENDOR_PATTERN = /(openai|anthropic|gemini|claude|gpt-|chatgpt|deepseek|mistral|llama|qwen)/i;

type Params = Record<string, string | number | boolean>;
type Path = string;

interface I18nValue {
  lang: Lang;
  dictionary: Dictionary;
  setLang: (lang: Lang) => void;
  t: (path: Path, params?: Params) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

function lookup(dict: Dictionary, path: string): string {
  // Errors dictionary uses flat keys containing literal dots (e.g. 'flow.error.cycle').
  if (path.startsWith('errors.') && path.slice(7) in dict.errors) {
    const flat = (dict.errors as Record<string, unknown>)[path.slice(7)];
    if (typeof flat === 'string') return flat;
  }
  const value = path.split('.').reduce<unknown>((acc, part) => {
    if (acc && typeof acc === 'object' && part in acc) return (acc as Record<string, unknown>)[part];
    return undefined;
  }, dict);
  return typeof value === 'string' ? value : path;
}

function interpolate(template: string, params?: Params): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in params ? String(params[key]) : match);
}

function initialLang(): Lang {
  const hash = window.location.hash.replace(/^#/, '');
  if (hash.startsWith('/en') || hash.startsWith('/en?')) return 'en';
  return document.documentElement.lang === 'en' ? 'en' : 'id';
}

export function I18nProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [lang, setLangState] = useState<Lang>(initialLang);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]').forEach((link) => {
      const target = link.getAttribute('hreflang');
      if (target === lang || target === 'x-default') link.removeAttribute('disabled');
      else link.setAttribute('disabled', '');
    });
  }, [lang]);

  const setLang = useCallback((next: Lang) => setLangState(next), []);
  const t = useCallback((path: string, params?: Params) =>
    interpolate(lookup(DICTS[lang], path), params), [lang]);

  const value = useMemo(() => ({ lang, dictionary: DICTS[lang], setLang, t }), [lang, setLang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n must be used inside I18nProvider');
  return value;
}

/** Map an error envelope to a translated string. Unknown codes never leak through. */
export function translateError(error: ErrorEnvelope['error'], t: I18nValue['t']): string {
  if (error.messageKey in DICTS.id.errors && VENDOR_PATTERN.test(error.message)) {
    return t(`errors.${error.messageKey}`, error.params);
  }
  if ((ERROR_CODES as readonly string[]).includes(error.code)) {
    return t(`errors.${error.code}`, error.params);
  }
  return t('errors.INTERNAL_ERROR');
}
