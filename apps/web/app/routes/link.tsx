import { parseStatisticsRange, statisticsDimensions, statisticsRanges } from '@kandlink/core';
import { Button, ButtonLink, cx, EmptyState } from '@kandlink/ui';
import { useState } from 'react';
import { Form, Link, redirect } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { CopyButton } from '../components/links/CopyButton.tsx';
import { DeleteLinkDialog, EditLinkDialog } from '../components/links/LinkDialogs.tsx';
import { LinkTicket } from '../components/links/LinkTicket.tsx';
import { RouterLink } from '../components/RouterLink.tsx';
import {
  Breakdowns,
  ClicksChart,
  RangeNav,
  StatisticsTotals,
} from '../components/stats/Statistics.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import {
  isLinkBlockedError,
  linkErrorResponse,
  linkTitleMaxLength,
  targetUrlMaxLength,
  toLinkView,
} from '../lib/links.server.ts';
import { logger } from '../lib/logger.server.ts';
import { requireAuthServices, requireUser } from '../lib/session.server.ts';
import styles from './links.module.css';

import type { Route } from './+types/link';
import type { StatisticsRange } from '@kandlink/core';

const dayMs = 24 * 60 * 60 * 1000;

/** Days that a range spans, for the average per day; "all time" counts from the creation. */
function daysOf(range: StatisticsRange, createdAt: Date, now: Date): number {
  switch (range) {
    case '24h':
      return 1;
    case '7d':
      return 7;
    case '30d':
      return 30;
    case 'all':
      return Math.max(1, Math.ceil((now.getTime() - createdAt.getTime()) / dayMs));
  }
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const { searchParams } = new URL(request.url);
  const range = parseStatisticsRange(searchParams.get('range'));
  try {
    const link = await services.links.get(user, params.id);
    const statistics = await services.statistics.get(user, link.id, range);
    // The dialog to delete the link tells how many clicks go with it: all of them.
    const allClicks =
      range === 'all'
        ? statistics.clicks
        : (await services.statistics.get(user, link.id, 'all')).clicks;
    const now = new Date();
    return {
      brandName: siteConfig.brand.name,
      username: user.username,
      link: toLinkView(link, now),
      allClicks,
      created: searchParams.get('created') === '1',
      saved: searchParams.get('saved') === '1',
      limits: { targetUrl: targetUrlMaxLength, title: linkTitleMaxLength },
      ranges: statisticsRanges,
      dimensions: statisticsDimensions,
      statistics,
      perDay: statistics.clicks / daysOf(range, link.createdAt, now),
    };
  } catch (error) {
    throw linkErrorResponse(request, error);
  }
}

/**
 * Pauses or resumes a link from its page. Works without JavaScript and ends on the same
 * page (and time range), which shows the new state.
 */
export async function action({ request, context, params }: Route.ActionArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const status = formValue(form, 'status');
  if (status === 'active' || status === 'disabled') {
    try {
      const link = await services.links.update(user, params.id, { status });
      logger.info({ userId: user.id, linkId: link.id, status }, 'Link state changed');
    } catch (error) {
      if (!isLinkBlockedError(error)) {
        throw linkErrorResponse(request, error);
      }
    }
  }
  // The range comes from the form: the URL of a data request is not the page's.
  const range = formValue(form, 'range');
  const query = range === undefined ? '' : `?range=${parseStatisticsRange(range)}`;
  return redirect(`/links/${params.id}${query}`, { status: 303 });
}

type OpenDialog = 'edit' | 'delete';

/**
 * One link: its ticket with the facts, the QR code and the buttons to copy, edit, pause and
 * delete it, and below it its statistics for a time range (a URL parameter, so it works without
 * JavaScript and can be bookmarked). New links land here. Editing and deleting open the dialogs
 * of the dashboard once JavaScript runs; their pages are the fallback.
 */
export default function LinkPage({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const { link, statistics } = loaderData;
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const closeDialog = () => {
    setDialog(null);
  };
  const blocked = link.state === 'blocked';
  const chartTitle =
    statistics.unit === 'week'
      ? t('links.stats.chartTitleWeeks')
      : t(`links.stats.chartTitle.${statistics.range}`);
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="links"
      pageTitle={link.shortText}
    >
      <div className={styles.wide}>
        <Link to="/" className={cx(styles.navLink, 'text-action')}>
          <svg
            className={styles.backArrow}
            viewBox="0 0 16 16"
            width="16"
            height="16"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M13 8H3.5M7.5 3.75 3.25 8l4.25 4.25" />
          </svg>
          <span>{t('links.page.back')}</span>
        </Link>
        {loaderData.created ? (
          <p role="status" className={styles.status}>
            {t('links.page.created')}
          </p>
        ) : null}
        {loaderData.saved ? (
          <p role="status" className={styles.status}>
            {t('links.page.saved')}
          </p>
        ) : null}
        {link.blockReason !== null || link.targetBlocked ? (
          <section className={styles.blocked} aria-labelledby="blocked-title">
            <h2 id="blocked-title" className={styles.sectionTitle}>
              {t('links.page.blockedTitle')}
            </h2>
            <p>
              {link.blockReason === null
                ? t('links.page.targetBlockedBody')
                : t('links.page.blockedBody', {
                    reason: t(`links.blockReasons.${link.blockReason}`),
                  })}
            </p>
          </section>
        ) : null}
        <LinkTicket
          link={link}
          actions={
            <>
              <CopyButton link={link} variant="primary" />
              {blocked ? null : (
                <>
                  <ButtonLink
                    href={`/links/${link.id}/edit`}
                    linkComponent={RouterLink}
                    variant="secondary"
                    onClick={(event) => {
                      event.preventDefault();
                      setDialog('edit');
                    }}
                  >
                    {t('links.page.edit')}
                  </ButtonLink>
                  <Form method="post">
                    <CsrfField />
                    <input type="hidden" name="range" value={statistics.range} />
                    <input
                      type="hidden"
                      name="status"
                      value={link.state === 'disabled' ? 'active' : 'disabled'}
                    />
                    <Button type="submit" variant="secondary">
                      {link.state === 'disabled'
                        ? t('links.page.activate')
                        : t('links.page.deactivate')}
                    </Button>
                  </Form>
                </>
              )}
              <ButtonLink
                href={`/links/${link.id}/delete`}
                linkComponent={RouterLink}
                variant="secondary"
                className={styles.destructiveButton}
                onClick={(event) => {
                  event.preventDefault();
                  setDialog('delete');
                }}
              >
                {t('links.page.delete')}
              </ButtonLink>
            </>
          }
        />
        <section aria-labelledby="statistics-title" className={styles.statistics}>
          <div className={styles.statisticsHead}>
            <h2 id="statistics-title" className={styles.statisticsTitle}>
              {t('links.stats.heading')}
            </h2>
            <RangeNav
              base={`/links/${link.id}`}
              ranges={loaderData.ranges}
              current={statistics.range}
            />
          </div>
          <StatisticsTotals statistics={statistics} perDay={loaderData.perDay} />
          {statistics.clicks === 0 ? (
            <EmptyState>{t('links.stats.empty')}</EmptyState>
          ) : (
            <>
              <ClicksChart statistics={statistics} title={chartTitle} titleHidden />
              <h3 className="visually-hidden">{t('links.stats.breakdownsTitle')}</h3>
              <Breakdowns statistics={statistics} dimensions={loaderData.dimensions} />
            </>
          )}
        </section>
      </div>
      {dialog === 'edit' ? (
        <EditLinkDialog onClose={closeDialog} link={link} limits={loaderData.limits} />
      ) : null}
      {dialog === 'delete' ? (
        <DeleteLinkDialog
          onClose={closeDialog}
          link={{
            id: link.id,
            code: link.code,
            shortText: link.shortText,
            clicks: loaderData.allClicks,
          }}
        />
      ) : null}
    </AppShell>
  );
}
