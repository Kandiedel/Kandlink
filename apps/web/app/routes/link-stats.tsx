import { parseStatisticsRange, statisticsDimensions, statisticsRanges } from '@kandlink/core';
import { BarChart, cx, EmptyState, SegmentedNav } from '@kandlink/ui';
import { Link } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { StayingLink } from '../components/RouterLink.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { fallbackTimeZone } from '../lib/local-time.ts';
import { linkErrorResponse, toLinkView } from '../lib/links.server.ts';
import { requireAuthServices, requireUser } from '../lib/session.server.ts';
import { useTimeZone } from '../lib/time-zone.ts';
import styles from './link-stats.module.css';
import linkStyles from './links.module.css';

import type { Route } from './+types/link-stats';
import type { AppTranslator } from '@kandlink/i18n';
import type { BarDatum } from '@kandlink/ui';

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const range = parseStatisticsRange(new URL(request.url).searchParams.get('range'));
  try {
    const link = await services.links.get(user, params.id);
    const statistics = await services.statistics.get(user, link.id, range);
    return {
      brandName: siteConfig.brand.name,
      username: user.username,
      link: toLinkView(link),
      ranges: statisticsRanges,
      dimensions: statisticsDimensions,
      statistics,
    };
  } catch (error) {
    throw linkErrorResponse(request, error);
  }
}

type LoaderData = Route.ComponentProps['loaderData'];
type Statistics = LoaderData['statistics'];
type Dimension = LoaderData['dimensions'][number];

/**
 * Statistics of one link: clicks and visitors in a time range (a URL parameter, so it works
 * without JavaScript and can be bookmarked), their course as a bar chart with a table, and
 * where they come from. Only the owner sees them; anyone else gets "not found".
 */
export default function LinkStatsPage({ loaderData }: Route.ComponentProps) {
  const { t, formatNumber } = useTranslator();
  const { link, statistics } = loaderData;
  const base = `/links/${link.id}/stats`;
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="links"
      pageTitle={t('links.stats.title', { short: link.shortText })}
    >
      <div className={styles.page}>
        <Link to={`/links/${link.id}`} className={cx(linkStyles.navLink, 'text-action')}>
          {t('links.stats.back')}
        </Link>
        <header className={styles.header}>
          <h1 className={linkStyles.title}>{t('links.stats.heading')}</h1>
          <p className={styles.subject}>
            {link.title === null ? null : <span>{link.title}</span>}
            <span className={linkStyles.code}>{link.shortText}</span>
          </p>
        </header>
        <SegmentedNav
          label={t('links.stats.rangeLabel')}
          linkComponent={StayingLink}
          items={loaderData.ranges.map((range) => ({
            id: range,
            href: `${base}?range=${range}`,
            label: t(`links.stats.ranges.${range}`),
            current: range === statistics.range,
          }))}
        />
        <dl className={styles.totals}>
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
        {statistics.clicks === 0 ? (
          <EmptyState>{t('links.stats.empty')}</EmptyState>
        ) : (
          <>
            <ClicksChart statistics={statistics} />
            <section aria-labelledby="breakdowns-title" className={linkStyles.section}>
              <h2 id="breakdowns-title" className={linkStyles.sectionTitle}>
                {t('links.stats.breakdownsTitle')}
              </h2>
              <div className={styles.breakdowns}>
                {loaderData.dimensions.map((dimension) => (
                  <BreakdownTable key={dimension} dimension={dimension} statistics={statistics} />
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}

function ClicksChart({ statistics }: { readonly statistics: Statistics }) {
  const translator = useTranslator();
  const { t, formatNumber } = translator;
  const timeZone = useTimeZone();
  // Hours follow the browser's zone once it is known; days and weeks are UTC days, like the
  // stored aggregates.
  const zone = statistics.unit === 'hour' ? (timeZone ?? fallbackTimeZone) : 'UTC';
  const data: BarDatum[] = statistics.buckets.map((bucket) => ({
    label: periodLabel(translator, statistics, bucket.start, zone),
    value: bucket.clicks,
    displayValue: formatNumber(bucket.clicks),
  }));
  const title =
    statistics.unit === 'week'
      ? t('links.stats.chartTitleWeeks')
      : t(`links.stats.chartTitle.${statistics.range}`);
  const first = data[0]?.label;
  const last = data.at(-1)?.label;
  return (
    <section aria-labelledby="chart-title" className={styles.chart}>
      <h2 id="chart-title" className={linkStyles.sectionTitle}>
        {title}
      </h2>
      <BarChart
        title={title}
        data={data}
        height={180}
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
  statistics: Statistics,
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

function BreakdownTable({
  dimension,
  statistics,
}: {
  readonly dimension: Dimension;
  readonly statistics: Statistics;
}) {
  const translator = useTranslator();
  const { t, formatNumber } = translator;
  const breakdown = statistics.breakdowns[dimension];
  const rows = [
    ...breakdown.top.map((entry) => ({
      key: `value-${entry.value}`,
      label: valueLabel(translator, dimension, entry.value),
      clicks: entry.clicks,
    })),
    ...(breakdown.otherClicks > 0
      ? [{ key: 'other', label: t('links.stats.other'), clicks: breakdown.otherClicks }]
      : []),
  ];
  const id = `breakdown-${dimension}`;
  return (
    <table className={styles.breakdown} aria-labelledby={id}>
      <caption id={id} className={styles.caption}>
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
function valueLabel({ t, locale }: AppTranslator, dimension: Dimension, value: string): string {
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
