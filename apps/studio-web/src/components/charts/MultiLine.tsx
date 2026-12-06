import { useState } from 'react';
import { useI18n } from '../../i18n/index.ts';
import { ChartFrame, ChartTooltip, type ChartDatum } from './ChartFrame.tsx';
import type { Series } from './SmallMultiples.tsx';

/** Multi-line trend, max three series, one shared y-axis, crosshair tooltip. */
export function MultiLine({ title, hint, categories, series }: {
  title: string; hint?: string | undefined; categories: readonly string[]; series: readonly Series[];
}): React.JSX.Element {
  const { t } = useI18n();
  const [focused, setFocused] = useState<number | null>(null);
  const colors = ['var(--chart-slot-1)', 'var(--chart-slot-2)', 'var(--chart-slot-3)'];
  const all = series.flatMap((item) => item.values);
  const max = Math.max(1, ...all.map(Math.abs));
  const min = Math.min(0, ...all);
  const y = (value: number): number => 96 - ((value - min) / (max - min || 1)) * 84;
  const x = (index: number): number => 40 + (index / Math.max(1, categories.length - 1)) * 460;
  const table: ChartDatum[] = categories.flatMap((category, index) => series.map((item) => ({
    label: `${category} · ${item.label}`,
    value: item.values[index] ?? 0,
    formatted: item.formatted(item.values[index] ?? 0),
  })));
  return (
    <ChartFrame title={title} hint={hint} data={table}
      columns={[t('admin.range'), t('billing.colAmount')]}>
      <div className="stack">
        <div className="chart-legend">
          {series.map((item, index) => (
            <span key={item.key}><span className="swatch" style={{ background: colors[index] }} />{item.label}</span>
          ))}
        </div>
        <div className="chart-wrap" style={{ position: 'relative' }}>
          <svg viewBox="0 0 520 110" role="img" aria-label={`${title} — ${t('chart.tooltipHint')}`}
            style={{ width: '100%', height: 'auto', display: 'block' }}>
            <g className="chart-grid">
              {[12, 54, 96].map((line) => <line key={line} x1={40} x2={500} y1={line} y2={line} />)}
            </g>
            <text className="chart-axis" x={2} y={16}>{max.toFixed(0)}</text>
            <text className="chart-axis" x={2} y={99}>{min.toFixed(0)}</text>
            {focused !== null && <line x1={x(focused)} x2={x(focused)} y1={8} y2={98} stroke="var(--color-ash)" strokeWidth={1} />}
            {series.map((item, seriesIndex) => (
              <polyline key={item.key} fill="none" stroke={colors[seriesIndex]} strokeWidth={2}
                strokeLinejoin="round" strokeLinecap="round"
                points={item.values.map((value, index) => `${x(index)},${y(value)}`).join(' ')} />
            ))}
            {categories.map((category, index) => (
              <g key={category} tabIndex={0} role="img"
                aria-label={`${category}: ${series.map((s) => `${s.label} ${s.formatted(s.values[index] ?? 0)}`).join(', ')}`}
                onMouseEnter={() => setFocused(index)} onMouseLeave={() => setFocused(null)}
                onFocus={() => setFocused(index)} onBlur={() => setFocused(null)}
                style={{ cursor: 'default' }}>
                <rect x={x(index) - 12} y={2} width={24} height={104} fill="transparent" />
                <text className="chart-axis" x={x(index)} y={108} textAnchor="middle">{category.slice(-5)}</text>
              </g>
            ))}
          </svg>
          {focused !== null && (
            <ChartTooltip active value={series.map((s) => `${s.label}: ${s.formatted(s.values[focused] ?? 0)}`).join(' · ')}
              label={categories[focused]} x={Math.min(360, x(focused) - 40)} y={4} />
          )}
        </div>
      </div>
    </ChartFrame>
  );
}
