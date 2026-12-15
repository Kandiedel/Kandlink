import { Button, cx, Dialog, SelectField, TextField } from '@kandlink/ui';
import { useState } from 'react';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { LocalDateTime } from '../components/links/LocalDateTime.tsx';
import { requireAdmin } from '../lib/admin.server.ts';
import { siteConfig } from '../lib/config.server.ts';
import { domainsHref } from '../lib/domain-list.ts';
import {
  blockedDomainNoteMaxLength,
  blockedDomainReasons,
  domainFormErrors,
  normalizeDomainSearch,
} from '../lib/domains.server.ts';
import { formValue } from '../lib/forms.server.ts';
import { useHydrated } from '../lib/hydrated.ts';
import { useTranslator } from '../lib/i18n.ts';
import { isValidationError } from '../lib/links.server.ts';
import { logger } from '../lib/logger.server.ts';
import { requestError } from '../lib/request-error.server.ts';
import { requireAuthServices } from '../lib/session.server.ts';
import styles from './admin.module.css';
import formStyles from './links.module.css';

import type { Route } from './+types/admin-domains';

export async function loader({ request, context }: Route.LoaderArgs) {
  const admin = requireAdmin(request, context);
  const services = requireAuthServices(request, context);
  const query = new URL(request.url).searchParams;
  const search = normalizeDomainSearch(query.get('q') ?? undefined);
  const requested = Number(query.get('page') ?? '1');
  const done = query.get('done');
  const found = await services.domains.list(admin, {
    search,
    page: Number.isInteger(requested) && requested > 0 ? requested : 1,
  });
  return {
    brandName: siteConfig.brand.name,
    username: admin.username,
    search: search ?? '',
    page: found.page,
    pageCount: found.pageCount,
    total: found.total,
    done: done === 'added' || done === 'removed' ? done : null,
    configured: siteConfig.links.blockedDomains.length > 0,
    reasons: blockedDomainReasons,
    noteMaxLength: blockedDomainNoteMaxLength,
    domains: found.domains.map((entry) => ({
      id: entry.id,
      domain: entry.domain,
      reason: entry.reason,
      note: entry.note,
      createdAt: entry.createdAt.toISOString(),
      createdByUsername: entry.createdByUsername,
    })),
  };
}

/**
 * Adds a domain to the list. New links to it are refused at once; the redirect service
 * reads the list every minute, so existing links stop within a minute. The note stays out
 * of the log.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const admin = requireAdmin(request, context);
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  if (formValue(form, 'intent') !== 'add') {
    throw requestError(request, 400);
  }
  const values = {
    domain: formValue(form, 'domain') ?? '',
    reason: formValue(form, 'reason') ?? '',
    note: formValue(form, 'note') ?? '',
  };
  try {
    const domain = await services.domains.add(admin, values);
    logger.info({ adminId: admin.id, domain, reason: values.reason }, 'Domain blocked');
  } catch (error) {
    if (isValidationError(error)) {
      return data({ values, errors: domainFormErrors(error.fieldErrors) }, { status: 400 });
    }
    throw error;
  }
  return redirect('/admin/domains?done=added', 303);
}

interface Entry {
  readonly id: string;
  readonly domain: string;
}

/**
 * The admins' list of blocked domains: add one, find one, take one off the list. Removing
 * asks first, in a dialog, or without JavaScript on a page of its own.
 */
export default function AdminDomains({ loaderData, actionData }: Route.ComponentProps) {
  const { t, formatNumber } = useTranslator();
  const hydrated = useHydrated();
  const navigation = useNavigation();
  const [removing, setRemoving] = useState<Entry | null>(null);
  const adding = navigation.state === 'submitting' && navigation.formData?.get('intent') === 'add';
  const removingBusy =
    navigation.state === 'submitting' && navigation.formAction.endsWith('/remove');
  const errors = actionData?.errors ?? {};
  const values = actionData?.values;
  const { search, page, pageCount } = loaderData;
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="account"
      pageTitle={t('admin.domains.title')}
    >
      <div className={formStyles.page}>
        <Link to="/admin" className={cx(formStyles.navLink, 'text-action')}>
          {t('admin.back')}
        </Link>
        <h1 className={formStyles.title}>{t('admin.domains.title')}</h1>
        <p className={formStyles.body}>{t('admin.domains.intro')}</p>
        {loaderData.configured ? (
          <p className={formStyles.body}>{t('admin.domains.configured')}</p>
        ) : null}
        {loaderData.done === null ? null : (
          <p role="status" className={formStyles.status}>
            {t(loaderData.done === 'added' ? 'admin.domains.added' : 'admin.domains.removed')}
          </p>
        )}
        <section className={formStyles.section} aria-labelledby="add-title">
          <h2 id="add-title" className={formStyles.sectionTitle}>
            {t('admin.domains.add.title')}
          </h2>
          <Form method="post" className={formStyles.form} noValidate>
            <CsrfField />
            <input type="hidden" name="intent" value="add" />
            <TextField
              type="text"
              name="domain"
              label={t('admin.domains.add.domain')}
              hint={t('admin.domains.add.domainHint')}
              defaultValue={values?.domain ?? ''}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              translate="no"
              required
              error={errors.domain === undefined ? undefined : t(errors.domain)}
            />
            <SelectField
              name="reason"
              label={t('admin.domains.add.reason')}
              required
              defaultValue={values?.reason ?? ''}
              options={[
                { value: '', label: t('admin.block.choose') },
                ...loaderData.reasons.map((reason) => ({
                  value: reason,
                  label: t(`links.blockReasons.${reason}`),
                })),
              ]}
              error={errors.reason === undefined ? undefined : t(errors.reason)}
            />
            <TextField
              type="text"
              name="note"
              label={t('admin.block.note')}
              hint={t('admin.block.noteHint', { count: loaderData.noteMaxLength })}
              autoComplete="off"
              defaultValue={values?.note ?? ''}
              error={errors.note === undefined ? undefined : t(errors.note)}
            />
            <Button
              type="submit"
              variant="destructive"
              busy={adding}
              busyLabel={t('admin.domains.add.busy')}
            >
              {t('admin.domains.add.submit')}
            </Button>
          </Form>
        </section>
        <section className={formStyles.section} aria-labelledby="list-title">
          <h2 id="list-title" className={formStyles.sectionTitle}>
            {t('admin.domains.list.title', { count: formatNumber(loaderData.total) })}
          </h2>
          <Form method="get" action="/admin/domains" className={styles.find} role="search">
            <TextField
              type="search"
              name="q"
              label={t('admin.domains.search.label')}
              hint={t('admin.domains.search.hint')}
              defaultValue={search}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              translate="no"
            />
            <Button type="submit" variant="secondary">
              {t('admin.domains.search.submit')}
            </Button>
          </Form>
          {loaderData.domains.length === 0 ? (
            <p className={formStyles.body}>
              {t(search === '' ? 'admin.domains.list.empty' : 'admin.domains.list.noResults')}
            </p>
          ) : (
            <ol className={styles.reports}>
              {loaderData.domains.map((entry) => (
                <li key={entry.id} className={styles.report}>
                  <article aria-labelledby={`domain-${entry.id}`}>
                    <h3 id={`domain-${entry.id}`} className={styles.reportTitle} translate="no">
                      {entry.domain}
                    </h3>
                    <dl className={styles.facts}>
                      <div className={styles.fact}>
                        <dt>{t('admin.domains.list.reason')}</dt>
                        <dd>{t(`links.blockReasons.${entry.reason}`)}</dd>
                      </div>
                      <div className={styles.fact}>
                        <dt>
                          {t('admin.domains.list.added', {
                            admin: entry.createdByUsername ?? t('admin.history.deletedAdmin'),
                          })}
                        </dt>
                        <dd>
                          <LocalDateTime value={entry.createdAt} />
                        </dd>
                      </div>
                      {entry.note === null ? null : (
                        <div className={cx(styles.fact, styles.wide)}>
                          <dt>{t('admin.domains.list.note')}</dt>
                          <dd className={styles.description}>{entry.note}</dd>
                        </div>
                      )}
                    </dl>
                    <div className={styles.reportActions}>
                      {hydrated ? (
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            setRemoving(entry);
                          }}
                        >
                          {t('admin.domains.remove.open', { domain: entry.domain })}
                        </Button>
                      ) : (
                        <Link
                          to={`/admin/domains/${entry.id}/remove`}
                          className={cx(styles.action, 'text-action')}
                        >
                          {t('admin.domains.remove.open', { domain: entry.domain })}
                        </Link>
                      )}
                    </div>
                  </article>
                </li>
              ))}
            </ol>
          )}
          {pageCount > 1 ? (
            <nav aria-label={t('admin.reports.pagination')} className={styles.pagination}>
              {page > 1 ? (
                <Link
                  to={domainsHref({ search, page: page - 1 })}
                  rel="prev"
                  className={styles.action}
                >
                  {t('admin.domains.list.previous')}
                </Link>
              ) : null}
              <p className={styles.pageOf}>
                {t('admin.reports.page', {
                  page: formatNumber(page),
                  pages: formatNumber(pageCount),
                })}
              </p>
              {page < pageCount ? (
                <Link
                  to={domainsHref({ search, page: page + 1 })}
                  rel="next"
                  className={styles.action}
                >
                  {t('admin.domains.list.next')}
                </Link>
              ) : null}
            </nav>
          ) : null}
        </section>
      </div>
      {/* Closes by itself once the entry is gone: the list is loaded again after the removal. */}
      {removing === null || !loaderData.domains.some((entry) => entry.id === removing.id) ? null : (
        <Dialog
          open
          size="sm"
          onClose={() => {
            setRemoving(null);
          }}
          title={t('admin.domains.remove.title', { domain: removing.domain })}
          description={t('admin.domains.remove.body')}
          closeLabel={t('links.dialog.close')}
        >
          <Form
            method="post"
            action={`/admin/domains/${removing.id}/remove`}
            className={formStyles.form}
          >
            <CsrfField />
            <Button
              type="submit"
              variant="destructive"
              busy={removingBusy}
              busyLabel={t('admin.domains.remove.busy')}
            >
              {t('admin.domains.remove.submit')}
            </Button>
          </Form>
        </Dialog>
      )}
    </AppShell>
  );
}
