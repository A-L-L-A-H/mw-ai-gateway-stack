import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useI18n } from '../i18n/index.ts';

export function CopyButton({ value, labelKey, copiedKey }: {
  value: string; labelKey: string; copiedKey?: string;
}): React.JSX.Element {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (
    <>
      <button type="button" className="btn" onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setCopied(true);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => setCopied(false), 2000);
        });
      }}>
        {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
        {t(copied ? (copiedKey ?? labelKey) : labelKey)}
      </button>
      <span aria-live="polite" className="sr-only">{copied ? t(copiedKey ?? labelKey) : ''}</span>
    </>
  );
}
