import { useId, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n/index.ts';

export interface ChartDatum {
  label: string;
  value: number;
  formatted: string;
}

/** Shared tooltip: hover and keyboard focus produce the same visible text. */
export function ChartTooltip({ active, value, label, x, y }: {
  active: boolean; value: string; label?: string | undefined; x?: number | undefined; y?: number | undefined;
}): React.JSX.Element | null {
  const { t } = useI18n();
  if (!active) return null;
  return (
    <div className="chart-tooltip" role="status" style={{ left: x ?? 8, top: y ?? 8 }}>
      {label && <strong>{label}</strong>}{label ? ': ' : ''}{value}
      <span className="sr-only"> — {t('chart.close')}</span>
    </div>
  );
}

/** One chart = one table toggle. Table view carries the same values as the marks. */
export function ChartFrame({ title, hint, data, columns, children }: {
  title: string;
  hint?: string | undefined;
  data: ChartDatum[];
  columns?: readonly [string, string] | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const { t } = useI18n();
  const [showTable, setShowTable] = useState(false);
  const id = useId();
  const [firstHeader, secondHeader] = columns ?? [t('chart.tableCaption'), t('admin.grossMargin')];
  return (
    <section className="panel stack" aria-labelledby={id}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div><h3 id={id}>{title}</h3>{hint && <p className="muted" style={{ fontSize: '.78rem' }}>{hint}</p>}</div>
        <button type="button" className="btn" aria-pressed={showTable} onClick={() => setShowTable(!showTable)}>
          {t(showTable ? 'chartView' : 'chartTable')}
        </button>
      </div>
      {showTable ? (
        <table className="data-table">
          <caption className="sr-only">{t('chart.tableCaption')}: {title}</caption>
          <thead><tr><th scope="col">{firstHeader}</th><th scope="col">{secondHeader}</th></tr></thead>
          <tbody>{data.map((datum) => (
            <tr key={datum.label}><th scope="row">{datum.label}</th><td className="mono tabular">{datum.formatted}</td></tr>
          ))}</tbody>
        </table>
      ) : children}
    </section>
  );
}
