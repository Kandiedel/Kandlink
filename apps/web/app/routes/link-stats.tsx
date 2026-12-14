import { parseStatisticsRange, statisticsDimensions, statisticsRanges } from '@kandlink/core';
import { cx, EmptyState } from '@kandlink/ui';
import { Link } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import {
  Breakdowns,
  ClicksChart,
  RangeNav,
  StatisticsTotals,
} from '../components/stats/Statistics.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { linkErrorResponse, toLinkView } from '../lib/links.server.ts';
import { requireAuthServices, requireUser } from '../lib/session.server.ts';
import styles from './link-stats.module.css';
import linkStyles from './links.module.css';

import type { Route } from './+types/link-stats';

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

/**
 * Statistics of one link: clicks and visitors in a time range (a URL parameter, so it works
 * without JavaScript and can be bookmarked), their course as a bar chart with a table, and
 * where they come from. Only the owner sees them; anyone else gets "not found".
 */
export default function LinkStatsPage({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const { link, statistics } = loaderData;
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
        <RangeNav
          base={`/links/${link.id}/stats`}
          ranges={loaderData.ranges}
          current={statistics.range}
        />
        <StatisticsTotals statistics={statistics} />
        {statistics.clicks === 0 ? (
          <EmptyState>{t('links.stats.empty')}</EmptyState>
        ) : (
          <>
            <ClicksChart
              statistics={statistics}
              title={
                statistics.unit === 'week'
                  ? t('links.stats.chartTitleWeeks')
                  : t(`links.stats.chartTitle.${statistics.range}`)
              }
            />
            <section aria-labelledby="breakdowns-title" className={linkStyles.section}>
              <h2 id="breakdowns-title" className={linkStyles.sectionTitle}>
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
