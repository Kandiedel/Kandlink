import { useEffect, useRef, useState } from 'react';

import { cx } from '../../internal/cx.ts';
import styles from './Chart.module.css';
import { maxOf, round, sanitize } from './scale.ts';

import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';

export interface BarDatum {
  /** Category label, for example a date. */
  readonly label: string;
  readonly value: number;
  /** Formatted value for the table, for example with thousands separators. */
  readonly displayValue?: string;
  /** Period in the tooltip, for example the full date. Defaults to `label`. */
  readonly tooltipLabel?: string;
  /** Value in the tooltip, for example "12 clicks". Defaults to `displayValue`. */
  readonly tooltipValue?: string;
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
   * screen readers, which get the bars as a list and the table instead.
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
 *
 * The bars grow from the baseline when they appear (not with reduced motion). Every bar has a
 * column over the full height that shows a tooltip with period and value on hover and on
 * keyboard focus, and highlights its bar. The columns are one tab stop; the arrow keys, Home and End
 * move between them and Escape hides the tooltip. Tooltips are positioned by classes only,
 * since the CSP allows no inline styles.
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
  const last = data.length - 1;
  const [active, setActive] = useState(highlightIndex ?? last);
  const [dismissed, setDismissed] = useState(false);
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const columnsRef = useRef<HTMLDivElement>(null);
  const tabStop = Math.max(0, Math.min(active, last));

  // Touch: a tap or a slide along the chart shows the bar under the finger. The tooltip comes
  // from state, not from `:hover`, which would stay on the first bar that was touched.
  const touchAt = (event: PointerEvent<HTMLDivElement>) => {
    const columns = columnsRef.current;
    if (event.pointerType !== 'touch' || columns === null || data.length === 0) {
      return;
    }
    const rect = columns.getBoundingClientRect();
    const index = Math.floor(((event.clientX - rect.left) / rect.width) * data.length);
    setHovered(Math.max(0, Math.min(index, last)));
    setDismissed(false);
  };
  // A tap anywhere else puts the bar and its tooltip away again.
  const touching = hovered !== null;
  useEffect(() => {
    if (!touching) {
      return;
    }
    const away = (event: globalThis.PointerEvent) => {
      if (
        event.pointerType === 'touch' &&
        !columnsRef.current?.contains(event.target instanceof Node ? event.target : null)
      ) {
        setHovered(null);
      }
    };
    document.addEventListener('pointerdown', away);
    return () => {
      document.removeEventListener('pointerdown', away);
    };
  }, [touching]);

  const focusColumn = (index: number) => {
    setActive(index);
    setDismissed(false);
    columnsRef.current?.querySelectorAll<HTMLElement>('[role="listitem"]')[index]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = {
      ArrowLeft: tabStop - 1,
      ArrowUp: tabStop - 1,
      ArrowRight: tabStop + 1,
      ArrowDown: tabStop + 1,
      Home: 0,
      End: last,
    }[event.key];
    if (event.key === 'Escape') {
      setDismissed(true);
      return;
    }
    if (target === undefined) {
      return;
    }
    event.preventDefault();
    focusColumn(Math.max(0, Math.min(target, last)));
  };

  return (
    <div className={cx(styles.barChart, className)}>
      <div className={styles.plot}>
        <svg
          className={styles.bars}
          aria-hidden="true"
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
                className={
                  cx(
                    dimmed && styles.dimmed,
                    index === hovered && styles.hovered,
                    index === focused && styles.focused,
                  ) || undefined
                }
                x={index * SLOT + (SLOT - BAR) / 2}
                y={height - barHeight}
                width={BAR}
                height={barHeight}
              />
            );
          })}
          <line className={styles.baseline} x1="0" x2={width} y1={height - 0.5} y2={height - 0.5} />
        </svg>
        {data.length === 0 ? null : (
          // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Arrow keys move between the columns (roving tab stop), Escape hides the tooltip.
          <div
            ref={columnsRef}
            role="list"
            aria-label={title}
            className={cx(styles.columns, dismissed && styles.dismissed)}
            onKeyDown={onKeyDown}
            onPointerDown={touchAt}
            onPointerMove={touchAt}
          >
            {data.map((datum, index) => (
              // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Focus and pointer only keep the tab stop and the tooltip in step; the column does nothing on activation.
              <div
                key={`${datum.label}-${String(index)}`}
                role="listitem"
                tabIndex={index === tabStop ? 0 : -1}
                className={cx(
                  styles.column,
                  // Tooltips near the edges open inwards, so they stay inside the chart.
                  index < data.length / 4 && styles.start,
                  index >= (data.length * 3) / 4 && styles.end,
                )}
                onFocus={(event) => {
                  setActive(index);
                  setDismissed(false);
                  // The bar shows the focus ring only for keyboard focus, like :focus-visible.
                  setFocused(event.currentTarget.matches(':focus-visible') ? index : null);
                }}
                onBlur={() => {
                  setFocused(null);
                }}
                data-shown={index === hovered ? '' : undefined}
                onPointerEnter={(event) => {
                  if (event.pointerType !== 'touch') {
                    setHovered(index);
                    setDismissed(false);
                  }
                }}
                onPointerLeave={(event) => {
                  if (event.pointerType !== 'touch') {
                    setHovered((current) => (current === index ? null : current));
                  }
                }}
              >
                <span className={styles.tooltip}>
                  <span className={styles.tooltipLabel}>{datum.tooltipLabel ?? datum.label}</span>
                  <span className="visually-hidden">: </span>
                  <span className={styles.tooltipValue}>
                    {datum.tooltipValue ?? display(datum)}
                  </span>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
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
