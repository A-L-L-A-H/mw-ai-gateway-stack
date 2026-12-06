import { useState } from 'react';
import { useI18n } from '../../i18n/index.ts';
import { ChartFrame, ChartTooltip, type ChartDatum } from './ChartFrame.tsx';

export interface Series {
  key: string;
  label: string;
  values: number[];
  formatted: (value: number) => string;
}

/** Small-multiple bars by series. One axis, no dual scale, 2px gaps. */
export function SmallMultiples({ title, hint, categories, series }: {
  title: string;
  hint?: string | undefined;
  categories: readonly string[];
  series: readonly Series[];
}): React.JSX.Element {
  const { t } = useI18n();
  const [hovered, setHovered] = useState<string | null>(null);
  const colors = ['var(--chart-slot-1)', 'var(--chart-slot-2)', 'var(--chart-slot-3)'];
  const table: ChartDatum[] = categories.flatMap((category, index) => series.map((item) => ({
    label: `${category} · ${item.label}`,
    value: item.values[index] ?? 0,
    formatted: item.formatted(item.values[index] ?? 0),
  })));
  return (
    <ChartFrame title={title} hint={hint} data={table}
      columns={[t('admin.colAlias'), t('billing.colAmount')]}>
      <div className="stack">
        <div className="chart-legend">
          {series.map((item, index) => (
            <span key={item.key}><span className="swatch" style={{ background: colors[index] }} />{item.label}</span>
          ))}
        </div>
        {series.map((item, seriesIndex) => {
          const max = Math.max(1, ...item.values.map(Math.abs));
          return (
            <div key={item.key} className="stack" style={{ gap: '.35rem' }}>
              <span className="mono muted" style={{ fontSize: '.72rem' }}>{item.label}</span>
              {categories.map((category, index) => {
                const value = item.values[index] ?? 0;
                const key = `${item.key}-${index}`;
                return (
                  <div key={key} className="row" style={{ flexWrap: 'nowrap', gap: '.5rem' }}>
                    <span className="mono" style={{ flex: '0 0 132px', fontSize: '.7rem', overflowWrap: 'anywhere' }}>{category}</span>
                    <div className="chart-wrap" style={{ flex: 1, height: 16, position: 'relative' }}>
                      <div tabIndex={0} role="img" aria-label={`${item.label}, ${category}: ${item.formatted(value)}`}
                        onMouseEnter={() => setHovered(key)} onMouseLeave={() => setHovered(null)}
                        onFocus={() => setHovered(key)} onBlur={() => setHovered(null)}
                        style={{ position: 'absolute', left: 0, top: 2, width: `${Math.max(2, Math.abs(value) / max * 100)}%`,
                          height: 12, borderRadius: '0 4px 4px 0', background: colors[seriesIndex] }} />
                      <ChartTooltip active={hovered === key} value={item.formatted(value)} label={category} x={4} y={-22} />
                    </div>
                    <span className="mono tabular" style={{ flex: '0 0 92px', fontSize: '.7rem', textAlign: 'right' }}>
                      {item.formatted(value)}
                    </span>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </ChartFrame>
  );
}
