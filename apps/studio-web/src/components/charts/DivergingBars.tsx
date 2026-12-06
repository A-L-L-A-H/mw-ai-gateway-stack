import { useState } from 'react';
import { useI18n } from '../../i18n/index.ts';
import { ChartFrame, ChartTooltip, type ChartDatum } from './ChartFrame.tsx';

/** Diverging bars: explicit zero baseline, negative values to the left. */
export function DivergingBars({ title, hint, data }: {
  title: string; hint?: string | undefined; data: ChartDatum[];
}): React.JSX.Element {
  const { t } = useI18n();
  const [hovered, setHovered] = useState<string | null>(null);
  const max = Math.max(1, ...data.map((d) => Math.abs(d.value)));
  const table = data.map((d) => ({ label: d.label, value: d.value, formatted: d.formatted }));
  return (
    <ChartFrame title={title} hint={hint} data={table}>
      <div className="chart-wrap stack" style={{ gap: '.4rem' }}>
        {data.map((datum) => {
          const width = Math.abs(datum.value) / max * 48;
          const negative = datum.value < 0;
          return (
            <div key={datum.label} className="row" style={{ gap: '.5rem', flexWrap: 'nowrap' }}>
              <span className="mono" style={{ flex: '0 0 132px', fontSize: '.72rem', overflowWrap: 'anywhere' }}>{datum.label}</span>
              <div className="chart-wrap" style={{ flex: 1, position: 'relative', height: 22,
                background: 'var(--color-asphalt)', border: '1px solid var(--color-line)' }}>
                <div aria-hidden="true" style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, background: 'var(--color-ash)' }} />
                <div tabIndex={0} role="img" aria-label={`${datum.label}: ${datum.formatted}`}
                  onMouseEnter={() => setHovered(datum.label)} onMouseLeave={() => setHovered(null)}
                  onFocus={() => setHovered(datum.label)} onBlur={() => setHovered(null)}
                  style={{
                    position: 'absolute', height: 12, top: 4, borderRadius: '0 4px 4px 0',
                    background: negative ? 'var(--chart-negative)' : 'var(--color-volt)',
                    left: negative ? `${50 - width}%` : '50%', width: `${width}%`, minWidth: 2,
                  }} />
                <ChartTooltip active={hovered === datum.label} value={datum.formatted} label={datum.label} x={4} y={-24} />
              </div>
              <span className="mono tabular" style={{ flex: '0 0 92px', fontSize: '.72rem', textAlign: 'right' }}>{datum.formatted}</span>
            </div>
          );
        })}
        <span className="mono muted" style={{ fontSize: '.68rem', textAlign: 'center' }}>{t('admin.zero')} | 0</span>
      </div>
    </ChartFrame>
  );
}
