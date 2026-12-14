import {
  ButtonLink,
  Button,
  EmptyState,
  LinkLedger,
  Menu,
  MenuLinkItem,
  SegmentedNav,
  SelectField,
  TextField,
} from '@kandlink/ui';
import { useEffect, useRef, useState } from 'react';
import { Form, Link, useNavigate } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { RouterLink, StayingLink } from '../components/RouterLink.tsx';
import { VerificationNotice } from '../components/VerificationNotice.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { linkListHref } from '../lib/link-list.ts';
import {
  linkSorts,
  linkStateFilters,
  parseLinkListQuery,
  toLinkView,
} from '../lib/links.server.ts';
import { requireAuthServices, requireUser } from '../lib/session.server.ts';
import styles from './home.module.css';
import formStyles from './links.module.css';

import type { LedgerRow } from '@kandlink/ui';
import type { ChangeEvent } from 'react';
import type { Route } from './+types/home';

export async function loader({ request, context }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const { searchParams } = new URL(request.url);
  const query = parseLinkListQuery(Object.fromEntries(searchParams));
  const now = new Date();
  const page = await services.links.list(user, query);
  return {
    brandName: siteConfig.brand.name,
    username: user.username,
    // The address is shown to its owner only, so they can spot a typo.
    unverifiedEmail: user.emailVerifiedAt === null ? user.email : null,
    verificationSent: searchParams.get('verification') === 'sent',
    deleted: searchParams.get('deleted') === '1',
    params: { search: query.search ?? '', state: query.state, sort: query.sort },
    filtered: query.search !== null || query.state !== 'all',
    filters: linkStateFilters,
    sorts: linkSorts,
    page: page.page,
    pageCount: page.pageCount,
    total: page.total,
    links: page.links.map((link) => ({
      ...toLinkView(link, now),
      clicks: link.clicks,
      trend: link.trend,
    })),
  };
}

/**
 * The dashboard: the user's links as a ledger with clicks and a 14-day trend, with search,
 * filter, sorting and pages. Every option is part of the URL, so it works without
 * JavaScript and can be bookmarked.
 */
export default function Home({ loaderData }: Route.ComponentProps) {
  const { t, formatNumber } = useTranslator();
  const navigate = useNavigate();
  const { params, links } = loaderData;
  const search = useLiveSearch(params.search);
  const verified = loaderData.unverifiedEmail === null;

  const rows: LedgerRow[] = links.map((link) => ({
    id: link.id,
    code: link.code,
    href: `/links/${link.id}`,
    target: link.targetUrl,
    title: link.title,
    clicks: formatNumber(link.clicks),
    trend: link.trend,
    ...(link.state === 'active'
      ? {}
      : { status: { status: link.state, label: t(`links.states.${link.state}`) } }),
    actions: (
      <Menu label={t('links.list.actions', { code: link.code })}>
        <MenuLinkItem href={`/links/${link.id}`} linkComponent={RouterLink}>
          {t('links.list.open')}
        </MenuLinkItem>
        <MenuLinkItem href={`/links/${link.id}/edit`} linkComponent={RouterLink}>
          {t('links.list.edit')}
        </MenuLinkItem>
        <MenuLinkItem
          href={`/links/${link.id}/delete`}
          linkComponent={RouterLink}
          tone="destructive"
        >
          {t('links.list.delete')}
        </MenuLinkItem>
      </Menu>
    ),
  }));

  const empty = loaderData.total === 0 && !loaderData.filtered;

  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="links"
      pageTitle={t('home.title')}
    >
      <div className={styles.head}>
        <h1 className={styles.title}>{t('home.title')}</h1>
        {verified && !empty ? (
          <ButtonLink href="/links/new" linkComponent={RouterLink}>
            {t('links.new.button')}
          </ButtonLink>
        ) : null}
      </div>
      {loaderData.deleted ? (
        <p role="status" className={formStyles.status}>
          {t('links.delete.done')}
        </p>
      ) : null}
      {loaderData.unverifiedEmail === null ? null : (
        <VerificationNotice email={loaderData.unverifiedEmail} sent={loaderData.verificationSent} />
      )}
      {empty ? (
        <EmptyState
          title={t('links.list.emptyTitle')}
          action={
            verified ? (
              <ButtonLink href="/links/new" linkComponent={RouterLink}>
                {t('links.list.emptyAction')}
              </ButtonLink>
            ) : undefined
          }
        >
          {t('links.list.emptyBody')}
        </EmptyState>
      ) : (
        <section className={styles.list} aria-labelledby="links-title">
          <h2 id="links-title" className="visually-hidden">
            {t('links.list.title')}
          </h2>
          <search className={styles.toolbar}>
            <Form
              method="get"
              action="/"
              className={styles.searchForm}
              preventScrollReset
              onSubmit={(event) => {
                search.cancel();
                event.preventDefault();
                void navigate(listHrefFromForm(event.currentTarget), { preventScrollReset: true });
              }}
            >
              <TextField
                type="search"
                name="q"
                label={t('links.list.searchLabel')}
                hint={t('links.list.searchHint')}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="search"
                value={search.value}
                onChange={search.onChange}
                onFocus={search.onFocus}
                onBlur={search.onBlur}
              />
              {params.state === 'all' ? null : (
                <input type="hidden" name="status" value={params.state} />
              )}
              <SelectField
                // A new sort mounts a fresh select, so the focus ring goes once a choice is made.
                key={params.sort}
                name="sort"
                label={t('links.list.sortLabel')}
                defaultValue={params.sort}
                options={loaderData.sorts.map((sort) => ({
                  value: sort,
                  label: t(`links.list.sorts.${sort}`),
                }))}
                className={styles.sort}
                onChange={(event) => {
                  const { form } = event.currentTarget;
                  if (form !== null) {
                    void navigate(listHrefFromForm(form), { preventScrollReset: true });
                  }
                }}
              />
              {/* The sort applies on change; without JavaScript this button does it. */}
              <noscript>
                <Button type="submit" variant="secondary" className={styles.apply}>
                  {t('links.list.apply')}
                </Button>
              </noscript>
            </Form>
            <div className={styles.filters}>
              <SegmentedNav
                label={t('links.list.filterLabel')}
                items={loaderData.filters.map((state) => ({
                  id: state,
                  href: linkListHref({ ...params, state }),
                  label: t(`links.list.filters.${state}`),
                  current: params.state === state,
                }))}
                linkComponent={StayingLink}
              />
            </div>
          </search>
          <p className={styles.results}>{t('links.list.results', { count: loaderData.total })}</p>
          {rows.length === 0 ? (
            <EmptyState
              title={t('links.list.noMatchTitle')}
              headingLevel={3}
              action={
                <ButtonLink href="/" variant="secondary" linkComponent={RouterLink}>
                  {t('links.list.reset')}
                </ButtonLink>
              }
            >
              {t('links.list.noMatchBody')}
            </EmptyState>
          ) : (
            <LinkLedger
              caption={t('links.list.title')}
              columns={{
                code: t('links.list.columns.code'),
                target: t('links.list.columns.target'),
                trend: t('links.list.columns.trend'),
                clicks: t('links.list.columns.clicks'),
                actions: t('links.list.columns.actions'),
              }}
              rows={rows}
              linkComponent={RouterLink}
            />
          )}
          {loaderData.pageCount > 1 ? (
            <nav aria-label={t('links.list.pagination')} className={styles.pagination}>
              {loaderData.page > 1 ? (
                <Link
                  to={linkListHref(params, loaderData.page - 1)}
                  rel="prev"
                  className={styles.pageLink}
                >
                  {t('links.list.previous')}
                </Link>
              ) : null}
              <p className={styles.pageOf}>
                {t('links.list.pageOf', {
                  page: formatNumber(loaderData.page),
                  count: formatNumber(loaderData.pageCount),
                })}
              </p>
              {loaderData.page < loaderData.pageCount ? (
                <Link
                  to={linkListHref(params, loaderData.page + 1)}
                  rel="next"
                  className={styles.pageLink}
                >
                  {t('links.list.next')}
                </Link>
              ) : null}
            </nav>
          ) : null}
        </section>
      )}
    </AppShell>
  );
}

/**
 * The list URL for the options in the search form, built like the links on the page: defaults
 * and an empty search are left out, so the URL stays as short as `/` or `/?sort=code`.
 */
function listHrefFromForm(form: HTMLFormElement): string {
  const data = new FormData(form);
  const field = (name: string, fallback: string): string => {
    const value = data.get(name);
    return typeof value === 'string' ? value : fallback;
  };
  return linkListHref({
    search: field('q', ''),
    state: field('status', 'all'),
    sort: field('sort', 'newest'),
  });
}

/** Wait after the last keystroke before the list updates, so typing stays smooth. */
const searchDelayMs = 300;

/**
 * The search field updates the list while typing. The field is controlled, so it keeps what
 * the user types; a new search from the URL (a filter link, "show all") replaces it only while
 * the field is not focused. Every update replaces the history entry, so Back skips keystrokes.
 */
function useLiveSearch(current: string) {
  const navigate = useNavigate();
  const [value, setValue] = useState(current);
  const [synced, setSynced] = useState(current);
  const [focused, setFocused] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  if (current !== synced) {
    setSynced(current);
    if (!focused) {
      setValue(current);
    }
  }

  useEffect(
    () => () => {
      clearTimeout(timerRef.current);
    },
    [],
  );

  return {
    value,
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      const { form } = event.currentTarget;
      setValue(event.currentTarget.value);
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        if (form !== null) {
          void navigate(listHrefFromForm(form), { replace: true, preventScrollReset: true });
        }
      }, searchDelayMs);
    },
    onFocus: () => {
      setFocused(true);
    },
    onBlur: () => {
      setFocused(false);
    },
    cancel: () => {
      clearTimeout(timerRef.current);
    },
  };
}
