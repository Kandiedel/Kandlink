import { cx } from '@kandlink/ui';
import { useState } from 'react';

import { useTranslator } from '../lib/i18n.ts';
import styles from './MiniBars.module.css';

export interface MiniBarsProps {
  /** One value per bar, oldest first; the last bar is today (UTC day). */
  readonly values: readonly number[];
  /** Accessible description; without it the bars are decorative (the numbers are next to them). */
  readonly label?: string | undefined;
  /** `inverse` on a ticket: the tooltip swaps the ticket's colours instead of the page's. */
  readonly tone?: 'default' | 'inverse';
  readonly className?: string | undefined;
}

/** Width of one slot in viewBox units; the bar takes 4 of it. */
const slot = 6;
const barWidth = 4;
const height = 28;
/** Even a day without clicks leaves a hairline, so the row of days stays visible. */
const minBar = 1.5;
const dayMs = 86_400_000;

/**
 * A row of small bars for a short series, such as the clicks of the last days. Drawn as SVG
 * with attributes only, so it needs no inline style (strict Content Security Policy) and
 * shows without JavaScript. It stretches to the width of its box. The bars rise from the
 * baseline when they appear; pointing at one highlights it and shows its day and clicks.
 */
export function MiniBars({ values, label, tone = 'default', className }: MiniBarsProps) {
  const { t, locale } = useTranslator();
  // The day is read once, so server and browser agree on the labels.
  const [today] = useState(() => Math.floor(Date.now() / dayMs));
  const [hovered, setHovered] = useState<number | null>(null);
  const max = Math.max(1, ...values);
  const width = Math.max(1, values.length) * slot;
  const a11y =
    label === undefined
      ? ({ 'aria-hidden': true } as const)
      : ({ role: 'img', 'aria-label': label } as const);
  const dayFormat = new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  });
  const last = values.length - 1;
  return (
    <div className={cx(styles.root, tone === 'inverse' && styles.inverse, className)}>
      <svg
        className={styles.bars}
        viewBox={`0 0 ${String(width)} ${String(height)}`}
        preserveAspectRatio="none"
        focusable="false"
        {...a11y}
      >
        {values.map((value, index) => {
          const barHeight = Math.max(minBar, (value / max) * height);
          return (
            <rect
              // The series has a fixed length and order, so the position is the identity.
              // eslint-disable-next-line @eslint-react/no-array-index-key -- see the line above
              key={index}
              className={cx(index === hovered && styles.hovered)}
              x={index * slot + (slot - barWidth) / 2}
              y={height - barHeight}
              width={barWidth}
              height={barHeight}
            />
          );
        })}
      </svg>
      {/* The tooltips are for the pointer; the numbers are on the page and the chart has its label. */}
      <div className={styles.columns} aria-hidden="true">
        {values.map((value, index) => (
          <div
            // Same fixed series as above.
            // eslint-disable-next-line @eslint-react/no-array-index-key -- see the line above
            key={index}
            className={cx(
              styles.column,
              index < values.length / 4 && styles.start,
              index >= (values.length * 3) / 4 && styles.end,
            )}
            onPointerEnter={() => {
              setHovered(index);
            }}
            onPointerLeave={() => {
              setHovered((current) => (current === index ? null : current));
            }}
          >
            <span className={styles.tooltip}>
              <span className={styles.tooltipLabel}>
                {dayFormat.format(new Date((today - (last - index)) * dayMs))}
              </span>
              <span className={styles.tooltipValue}>
                {t('links.stats.clickCount', { count: value })}
              </span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
