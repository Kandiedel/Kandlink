import { BarChart, cx, SegmentedNav } from '@kandlink/ui';
import { useId } from 'react';
import { Link } from 'react-router';

import { useTranslator } from '../../lib/i18n.ts';
import { fallbackTimeZone } from '../../lib/local-time.ts';
import { useTimeZone } from '../../lib/time-zone.ts';
import { StayingLink } from '../RouterLink.tsx';
import styles from './Statistics.module.css';

import type { LinkStatistics, StatisticsDimension, StatisticsRange, TopLink } from '@kandlink/core';
import type { AppTranslator } from '@kandlink/i18n';
import type { BarDatum } from '@kandlink/ui';

// The building blocks of the statistics pages and the overview.

export interface RangeNavProps {
  /** The page the ranges link to; the range is added as `?range=`. */
  readonly base: string;
  readonly ranges: readonly StatisticsRange[];
  readonly current: StatisticsRange;
}

/** The time ranges as links, so they work without JavaScript and can be bookmarked. */
export function RangeNav({ base, ranges, current }: RangeNavProps) {
  const { t } = useTranslator();
  return (
    <SegmentedNav
      label={t('links.stats.rangeLabel')}
      linkComponent={StayingLink}
      items={ranges.map((range) => ({
        id: range,
        href: `${base}?range=${range}`,
        label: t(`links.stats.ranges.${range}`),
        current: range === current,
      }))}
    />
  );
}

export interface StatisticsTotalsProps {
  readonly statistics: Pick<LinkStatistics, 'clicks' | 'uniqueVisitors'>;
  readonly className?: string | undefined;
}

/** Clicks and visitors of the range. */
export function StatisticsTotals({ statistics, className }: StatisticsTotalsProps) {
  const { t, formatNumber } = useTranslator();
  return (
    <dl className={cx(styles.totals, className)}>
      <div className={styles.total}>
        <dt>{t('links.stats.clicks')}</dt>
        <dd className={styles.totalValue}>{formatNumber(statistics.clicks)}</dd>
      </div>
      <div className={styles.total}>
        <dt>{t('links.stats.visitors')}</dt>
        <dd className={styles.totalValue}>{formatNumber(statistics.uniqueVisitors)}</dd>
        <dd className={styles.hint}>{t('links.stats.visitorsHint')}</dd>
      </div>
    </dl>
  );
}

export interface ClicksChartProps {
  readonly statistics: LinkStatistics;
  /** Heading of the section and accessible name of the chart. */
  readonly title: string;
  readonly height?: number;
  readonly className?: string | undefined;
}

/** Clicks per period as bars, with the exact numbers in a table. */
export function ClicksChart({ statistics, title, height = 180, className }: ClicksChartProps) {
  const translator = useTranslator();
  const { t, formatNumber } = translator;
  const timeZone = useTimeZone();
  const headingId = useId();
  // Hours follow the browser's zone once it is known; days and weeks are UTC days, like the
  // stored aggregates.
  const zone = statistics.unit === 'hour' ? (timeZone ?? fallbackTimeZone) : 'UTC';
  const data: BarDatum[] = statistics.buckets.map((bucket) => ({
    label: periodLabel(translator, statistics, bucket.start, zone),
    value: bucket.clicks,
    displayValue: formatNumber(bucket.clicks),
    tooltipLabel: periodDescription(translator, statistics, bucket.start, zone),
    tooltipValue: t('links.stats.clickCount', { count: bucket.clicks }),
  }));
  const first = data[0]?.label;
  const last = data.at(-1)?.label;
  return (
    <section aria-labelledby={headingId} className={cx(styles.chart, className)}>
      <h2 id={headingId} className={styles.sectionTitle}>
        {title}
      </h2>
      <BarChart
        title={title}
        data={data}
        height={height}
        tableToggleLabel={t('links.stats.showTable')}
        columnLabels={{
          label: t(`links.stats.period.${statistics.unit}`),
          value: t('links.stats.clicks'),
        }}
        {...(first === undefined || last === undefined
          ? {}
          : { axisLabels: { start: first, end: last } })}
      />
      <p className={styles.hint}>
        {statistics.unit !== 'hour'
          ? t('links.stats.utcDays')
          : timeZone === null
            ? t('links.stats.utcHours')
            : null}
      </p>
    </section>
  );
}

function periodLabel(
  { formatDate }: AppTranslator,
  statistics: LinkStatistics,
  start: string,
  timeZone: string,
): string {
  const date = new Date(start);
  if (statistics.unit === 'hour') {
    return formatDate(date, { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone });
  }
  const withYear = statistics.range === 'all';
  return formatDate(date, {
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : { weekday: 'short' }),
    timeZone,
  });
}

/** The full period of a bar for its tooltip, for example "Mon, 14 Dec, 14:00–15:00". */
function periodDescription(
  { t, formatDate }: AppTranslator,
  statistics: LinkStatistics,
  start: string,
  timeZone: string,
): string {
  const date = new Date(start);
  if (statistics.unit === 'hour') {
    const end = new Date(date.getTime() + 60 * 60 * 1000);
    const time = { hour: '2-digit', minute: '2-digit', timeZone } as const;
    const day = formatDate(date, { weekday: 'short', day: 'numeric', month: 'short', timeZone });
    return `${day}, ${formatDate(date, time)}–${formatDate(end, time)}`;
  }
  const day = formatDate(date, {
    ...(statistics.unit === 'day' ? { weekday: 'long' } : {}),
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone,
  });
  return statistics.unit === 'week' ? t('links.stats.weekOf', { date: day }) : day;
}

export interface BreakdownsProps {
  readonly statistics: LinkStatistics;
  readonly dimensions: readonly StatisticsDimension[];
  /** Values per table; the rest is added up as "other". */
  readonly limit?: number;
}

/** Where the clicks come from, one table per dimension. */
export function Breakdowns({ statistics, dimensions, limit }: BreakdownsProps) {
  return (
    <div className={styles.breakdowns}>
      {dimensions.map((dimension) => (
        <BreakdownTable
          key={dimension}
          dimension={dimension}
          statistics={statistics}
          {...(limit === undefined ? {} : { limit })}
        />
      ))}
    </div>
  );
}

function BreakdownTable({
  dimension,
  statistics,
  limit,
}: {
  readonly dimension: StatisticsDimension;
  readonly statistics: LinkStatistics;
  readonly limit?: number;
}) {
  const translator = useTranslator();
  const { t, formatNumber } = translator;
  const captionId = useId();
  const breakdown = statistics.breakdowns[dimension];
  const shown = limit === undefined ? breakdown.top : breakdown.top.slice(0, limit);
  const otherClicks =
    breakdown.otherClicks +
    breakdown.top.slice(shown.length).reduce((sum, entry) => sum + entry.clicks, 0);
  const rows = [
    ...shown.map((entry) => ({
      key: `value-${entry.value}`,
      label: valueLabel(translator, dimension, entry.value),
      clicks: entry.clicks,
    })),
    ...(otherClicks > 0
      ? [{ key: 'other', label: t('links.stats.other'), clicks: otherClicks }]
      : []),
  ];
  return (
    <table className={styles.breakdown} aria-labelledby={captionId}>
      <caption id={captionId} className={styles.caption}>
        {t(`links.stats.dimensions.${dimension}`)}
      </caption>
      <thead>
        <tr>
          <th scope="col" className="visually-hidden">
            {t(`links.stats.dimensions.${dimension}`)}
          </th>
          <th scope="col" className={styles.number}>
            {t('links.stats.clicks')}
          </th>
          <th scope="col" className={styles.number}>
            {t('links.stats.share')}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const share = statistics.clicks === 0 ? 0 : row.clicks / statistics.clicks;
          return (
            <tr key={row.key}>
              <th scope="row" className={styles.value}>
                <div className={styles.valueCell}>
                  <span className={styles.valueText}>{row.label}</span>
                  {/* An SVG attribute, not a style: the CSP allows no inline styles. */}
                  <svg
                    className={styles.meter}
                    viewBox="0 0 100 4"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                    focusable="false"
                  >
                    <rect width={Math.round(share * 1000) / 10} height="4" rx="1" />
                  </svg>
                </div>
              </th>
              <td className={styles.number}>{formatNumber(row.clicks)}</td>
              <td className={styles.number}>
                {formatNumber(share, { style: 'percent', maximumFractionDigits: 1 })}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Readable name of a stored value; the empty string stands for "unknown". */
function valueLabel(
  { t, locale }: AppTranslator,
  dimension: StatisticsDimension,
  value: string,
): string {
  if (value === '') {
    return dimension === 'referrer' ? t('links.stats.noReferrer') : t('links.stats.unknown');
  }
  if (dimension === 'device_type') {
    switch (value) {
      case 'desktop':
      case 'mobile':
      case 'tablet':
      case 'other':
        return t(`links.stats.devices.${value}`);
      default:
        return value;
    }
  }
  if (dimension === 'country') {
    try {
      return (
        new Intl.DisplayNames([locale], { type: 'region', fallback: 'code' }).of(value) ?? value
      );
    } catch {
      return value;
    }
  }
  return value;
}

export interface TopLinksProps {
  readonly links: readonly TopLink[];
  /** Total clicks of the range, for the share bars. */
  readonly total: number;
  readonly className?: string | undefined;
}

/** The most clicked links, each leading to its statistics. */
export function TopLinks({ links, total, className }: TopLinksProps) {
  const { t } = useTranslator();
  if (links.length === 0) {
    return <p className={cx(styles.hint, className)}>{t('stats.topEmpty')}</p>;
  }
  return (
    <ol className={cx(styles.topLinks, className)}>
      {links.map((link) => (
        <li key={link.id} className={styles.topLink}>
          <Link to={`/links/${link.id}/stats`} className={cx(styles.topName, 'text-action')}>
            {link.title === null ? null : <span className={styles.topTitle}>{link.title}</span>}
            <span className={styles.topCode} translate="no">
              {link.code}
            </span>
          </Link>
          <span className={styles.number}>{t('stats.topClicks', { count: link.clicks })}</span>
          <svg
            className={styles.meter}
            viewBox="0 0 100 4"
            preserveAspectRatio="none"
            aria-hidden="true"
            focusable="false"
          >
            <rect
              width={total === 0 ? 0 : Math.round((link.clicks / total) * 1000) / 10}
              height="4"
              rx="1"
            />
          </svg>
        </li>
      ))}
    </ol>
  );
}
