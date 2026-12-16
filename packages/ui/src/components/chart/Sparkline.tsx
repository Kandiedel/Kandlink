import { cx } from '../../internal/cx.ts';
import styles from './Chart.module.css';
import { sparklinePoints } from './scale.ts';

export interface SparklineProps {
  readonly values: readonly number[];
  readonly width?: number;
  readonly height?: number;
  /** `muted` for inactive links (expired, disabled). */
  readonly tone?: 'accent' | 'muted';
  /**
   * Accessible description of the trend. Leave it out when the same numbers are available as
   * text next to the sparkline, as in the link ledger; it is then hidden from screen readers.
   */
  readonly label?: string;
  readonly className?: string;
}

/** Small trend line without axes, for rows and tiles. */
export function Sparkline({
  values,
  width = 80,
  height = 22,
  tone = 'accent',
  label,
  className,
}: SparklineProps) {
  const a11y =
    label === undefined
      ? ({ 'aria-hidden': true } as const)
      : ({ role: 'img', 'aria-label': label } as const);
  return (
    <svg
      className={cx(styles.sparkline, styles[tone], className)}
      width={width}
      height={height}
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      focusable="false"
      {...a11y}
    >
      <polyline pathLength="1" points={sparklinePoints(values, width, height)} />
    </svg>
  );
}
