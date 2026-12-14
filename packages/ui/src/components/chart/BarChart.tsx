import { cx } from '../../internal/cx.ts';
import styles from './Chart.module.css';
import { maxOf, round, sanitize } from './scale.ts';

import type { ReactNode } from 'react';

export interface BarDatum {
  /** Category label, for example a date. */
  readonly label: string;
  readonly value: number;
  /** Formatted value for the table and tooltips, for example with thousands separators. */
  readonly displayValue?: string;
}

export interface BarChartProps {
  /** Accessible name of the chart and caption of its table, for example "Clicks, 7 days". */
  readonly title: string;
  readonly data: readonly BarDatum[];
  /** Height in px. The width follows the container. */
  readonly height?: number;
  /** Index of the bar to emphasise (the others are drawn lighter), for example today. */
  readonly highlightIndex?: number;
  /** Text of the toggle that reveals the data table, for example "Show as table". */
  readonly tableToggleLabel: ReactNode;
  /** Column headers of the data table. */
  readonly columnLabels: { readonly label: ReactNode; readonly value: ReactNode };
  /**
   * Labels of the first and the last bar, shown under the ends of the chart. Hidden from
   * screen readers, which get the table instead.
   */
  readonly axisLabels?: { readonly start: ReactNode; readonly end: ReactNode };
  readonly className?: string;
}

/** Width of one bar slot in viewBox units; the bar takes 80 % of it. */
const SLOT = 10;
const BAR = 8;

/**
 * Bar chart in the accent colour that scales to its container, with the exact numbers in a
 * table behind a native disclosure (works without JavaScript).
 */
export function BarChart({
  title,
  data,
  height = 160,
  highlightIndex,
  tableToggleLabel,
  columnLabels,
  axisLabels,
  className,
}: BarChartProps) {
  const max = maxOf(data.map((datum) => datum.value));
  const width = Math.max(data.length, 1) * SLOT;
  const display = (datum: BarDatum) => datum.displayValue ?? String(datum.value);

  return (
    <div className={cx(styles.barChart, className)}>
      <svg
        className={styles.bars}
        role="img"
        aria-label={title}
        width="100%"
        height={height}
        viewBox={`0 0 ${String(width)} ${String(height)}`}
        preserveAspectRatio="none"
        focusable="false"
      >
        {data.map((datum, index) => {
          const barHeight = max === 0 ? 0 : round((sanitize(datum.value) / max) * (height - 1));
          const dimmed = highlightIndex !== undefined && index !== highlightIndex;
          return (
            <rect
              key={`${datum.label}-${String(index)}`}
              className={dimmed ? styles.dimmed : undefined}
              x={index * SLOT + (SLOT - BAR) / 2}
              y={height - barHeight}
              width={BAR}
              height={barHeight}
            >
              <title>{`${datum.label}: ${display(datum)}`}</title>
            </rect>
          );
        })}
        <line className={styles.baseline} x1="0" x2={width} y1={height - 0.5} y2={height - 0.5} />
      </svg>
      {axisLabels === undefined ? null : (
        <p className={styles.axis} aria-hidden="true">
          <span>{axisLabels.start}</span>
          <span>{axisLabels.end}</span>
        </p>
      )}
      <details className={styles.table}>
        <summary className="text-action">{tableToggleLabel}</summary>
        <table>
          <caption className="visually-hidden">{title}</caption>
          <thead>
            <tr>
              <th scope="col">{columnLabels.label}</th>
              <th scope="col">{columnLabels.value}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((datum, index) => (
              <tr key={`${datum.label}-${String(index)}`}>
                <th scope="row">{datum.label}</th>
                <td>{display(datum)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
