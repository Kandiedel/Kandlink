import { Button, cx, SegmentedNav } from '@kandlink/ui';
import { Form, Link, redirect, useNavigation } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { LocalDateTime } from '../components/links/LocalDateTime.tsx';
import { RouterLink } from '../components/RouterLink.tsx';
import { isDomainError, requireAdmin } from '../lib/admin.server.ts';
import { siteConfig } from '../lib/config.server.ts';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { shortLinkPrefix } from '../lib/links.server.ts';
import { logger } from '../lib/logger.server.ts';
import { abuseReportPageSize, abuseReportStatuses, reportStatusOf } from '../lib/reports.server.ts';
import { requestError } from '../lib/request-error.server.ts';
import { requireAuthServices } from '../lib/session.server.ts';
import styles from './admin.module.css';
import formStyles from './links.module.css';

import type { Route } from './+types/admin-reports';

type ReportStatus = (typeof abuseReportStatuses)[number];

function reportsHref(status: ReportStatus, page = 1): string {
  const query = new URLSearchParams();
  if (status !== 'open') {
    query.set('status', status);
  }
  if (page > 1) {
    query.set('page', String(page));
  }
  const search = query.toString();
  return search === '' ? '/admin/reports' : `/admin/reports?${search}`;
}

type ReportLinkState = 'active' | 'blocked' | 'deleted';

function linkStateOf(blocked: boolean | null): ReportLinkState {
  if (blocked === null) {
    return 'deleted';
  }
  return blocked ? 'blocked' : 'active';
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const admin = requireAdmin(request, context);
  const services = requireAuthServices(request, context);
  const query = new URL(request.url).searchParams;
  const status = reportStatusOf(query.get('status'));
  const requested = Number(query.get('page') ?? '1');
  const page = Number.isInteger(requested) && requested > 0 ? requested : 1;
  const { reports, total } = await services.reports.list(admin, { status, page });
  return {
    brandName: siteConfig.brand.name,
    username: admin.username,
    status,
    statuses: abuseReportStatuses,
    page,
    pageCount: Math.max(1, Math.ceil(total / abuseReportPageSize)),
    done: query.get('done') === 'resolved',
    reports: reports.map((report) => ({
      id: report.id,
      code: report.code,
      shortText: `${shortLinkPrefix()}${report.code}`,
      category: report.category,
      description: report.description,
      createdAt: report.createdAt.toISOString(),
      resolvedAt: report.resolvedAt?.toISOString() ?? null,
      resolvedByUsername: report.resolvedByUsername,
      link: linkStateOf(report.linkBlocked),
    })),
  };
}

/** Marks a report as done and shows the open ones again. */
export async function action({ request, context }: Route.ActionArgs) {
  const admin = requireAdmin(request, context);
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  if (formValue(form, 'intent') !== 'resolve') {
    throw requestError(request, 400);
  }
  const reportId = formValue(form, 'reportId') ?? '';
  try {
    await services.reports.resolve(admin, reportId);
  } catch (error) {
    if (isDomainError(error) && error.code === 'not_found') {
      throw requestError(request, 404);
    }
    throw error;
  }
  logger.info({ adminId: admin.id, reportId }, 'Abuse report resolved');
  return redirect('/admin/reports?done=resolved', 303);
}

const linkStateMessages = {
  active: 'admin.reports.linkActive',
  blocked: 'admin.reports.linkBlocked',
  deleted: 'admin.reports.linkDeleted',
} as const;

/**
 * What people reported through the public form, newest first: open ones to deal with, and
 * the ones that are done. Blocking a link marks its open reports as done.
 */
export default function AdminReports({ loaderData }: Route.ComponentProps) {
  const { t, formatNumber } = useTranslator();
  const navigation = useNavigation();
  const busyReport =
    navigation.state === 'submitting' ? navigation.formData?.get('reportId') : undefined;
  const { status, page, pageCount } = loaderData;
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="account"
      pageTitle={t('admin.reports.title')}
    >
      <div className={formStyles.page}>
        <Link to="/admin" className={cx(formStyles.navLink, 'text-action')}>
          {t('admin.back')}
        </Link>
        <h1 className={formStyles.title}>{t('admin.reports.title')}</h1>
        {loaderData.done ? (
          <p role="status" className={formStyles.status}>
            {t('admin.reports.resolvedDone')}
          </p>
        ) : null}
        <SegmentedNav
          label={t('admin.reports.filters.label')}
          items={loaderData.statuses.map((item) => ({
            id: item,
            href: reportsHref(item),
            label: t(`admin.reports.filters.${item}`),
            current: item === status,
          }))}
          linkComponent={RouterLink}
        />
        {loaderData.reports.length === 0 ? (
          <p className={formStyles.body}>
            {t(status === 'open' ? 'admin.reports.emptyOpen' : 'admin.reports.emptyResolved')}
          </p>
        ) : (
          <ol className={styles.reports}>
            {loaderData.reports.map((report) => (
              <li key={report.id} className={styles.report}>
                <article aria-labelledby={`report-${report.id}`}>
                  <h2 id={`report-${report.id}`} className={styles.reportTitle} translate="no">
                    {report.shortText}
                  </h2>
                  <dl className={styles.facts}>
                    <div className={styles.fact}>
                      <dt>{t('admin.reports.category')}</dt>
                      <dd>{t(`links.blockReasons.${report.category}`)}</dd>
                    </div>
                    <div className={styles.fact}>
                      <dt>{t('admin.reports.reportedAt')}</dt>
                      <dd>
                        <LocalDateTime value={report.createdAt} />
                      </dd>
                    </div>
                    <div className={styles.fact}>
                      <dt>{t('admin.reports.link')}</dt>
                      <dd>{t(linkStateMessages[report.link])}</dd>
                    </div>
                    {report.resolvedAt === null ? null : (
                      <div className={styles.fact}>
                        <dt>
                          {t('admin.reports.resolved', {
                            admin: report.resolvedByUsername ?? t('admin.history.deletedAdmin'),
                          })}
                        </dt>
                        <dd>
                          <LocalDateTime value={report.resolvedAt} />
                        </dd>
                      </div>
                    )}
                    <div className={cx(styles.fact, styles.wide)}>
                      <dt>{t('admin.reports.description')}</dt>
                      <dd className={styles.description}>
                        {report.description ?? t('admin.reports.noDescription')}
                      </dd>
                    </div>
                  </dl>
                  <div className={styles.reportActions}>
                    {report.link === 'deleted' ? null : (
                      <Link
                        to={`/admin?${new URLSearchParams({ code: report.code }).toString()}`}
                        className={cx(styles.action, 'text-action')}
                      >
                        {t('admin.reports.check', { code: report.code })}
                      </Link>
                    )}
                    {report.resolvedAt === null ? (
                      <Form method="post">
                        <CsrfField />
                        <input type="hidden" name="intent" value="resolve" />
                        <input type="hidden" name="reportId" value={report.id} />
                        <Button
                          type="submit"
                          variant="secondary"
                          busy={busyReport === report.id}
                          busyLabel={t('admin.reports.resolveBusy')}
                        >
                          {t('admin.reports.resolve')}
                        </Button>
                      </Form>
                    ) : null}
                  </div>
                </article>
              </li>
            ))}
          </ol>
        )}
        {pageCount > 1 ? (
          <nav aria-label={t('admin.reports.pagination')} className={styles.pagination}>
            {page > 1 ? (
              <Link to={reportsHref(status, page - 1)} rel="prev" className={styles.action}>
                {t('admin.reports.previous')}
              </Link>
            ) : null}
            <p className={styles.pageOf}>
              {t('admin.reports.page', {
                page: formatNumber(page),
                pages: formatNumber(pageCount),
              })}
            </p>
            {page < pageCount ? (
              <Link to={reportsHref(status, page + 1)} rel="next" className={styles.action}>
                {t('admin.reports.next')}
              </Link>
            ) : null}
          </nav>
        ) : null}
      </div>
    </AppShell>
  );
}
