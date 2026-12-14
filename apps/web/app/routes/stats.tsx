import { parseStatisticsRange, statisticsDimensions, statisticsRanges } from '@kandlink/core';
import { EmptyState } from '@kandlink/ui';

import { AppShell } from '../components/AppShell.tsx';
import {
  Breakdowns,
  ClicksChart,
  RangeNav,
  StatisticsTotals,
  TopLinks,
} from '../components/stats/Statistics.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { requireAuthServices, requireUser } from '../lib/session.server.ts';
import styles from './stats.module.css';

import type { Route } from './+types/stats';

export async function loader({ request, context }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const range = parseStatisticsRange(new URL(request.url).searchParams.get('range'));
  return {
    brandName: siteConfig.brand.name,
    username: user.username,
    ranges: statisticsRanges,
    dimensions: statisticsDimensions,
    statistics: await services.statistics.overview(user, range),
  };
}

/**
 * The statistics of all of the user's links together: clicks and visitors in a time range,
 * their course, the most clicked links and where the clicks come from.
 */
export default function StatsPage({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const { statistics } = loaderData;
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="stats"
      pageTitle={t('stats.title')}
    >
      <div className={styles.page}>
        <h1 className={styles.title}>{t('stats.title')}</h1>
        <RangeNav base="/stats" ranges={loaderData.ranges} current={statistics.range} />
        <StatisticsTotals statistics={statistics} />
        {statistics.clicks === 0 ? (
          <EmptyState>{t('stats.empty')}</EmptyState>
        ) : (
          <>
            <ClicksChart
              statistics={statistics}
              title={
                statistics.unit === 'week'
                  ? t('stats.chartTitleWeeks')
                  : t(`stats.chartTitle.${statistics.range}`)
              }
            />
            <section aria-labelledby="top-title" className={styles.section}>
              <h2 id="top-title" className={styles.sectionTitle}>
                {t('stats.topTitle')}
              </h2>
              <TopLinks links={statistics.topLinks} total={statistics.clicks} />
            </section>
            <section aria-labelledby="breakdowns-title" className={styles.section}>
              <h2 id="breakdowns-title" className={styles.sectionTitle}>
                {t('links.stats.breakdownsTitle')}
              </h2>
              <Breakdowns statistics={statistics} dimensions={loaderData.dimensions} />
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
