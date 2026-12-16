import {
  ButtonLink,
  Button,
  EmptyState,
  LinkLedger,
  Menu,
  MenuItem,
  MenuLinkItem,
  SegmentedNav,
  SelectField,
  cx,
} from '@kandlink/ui';
import { useEffect, useRef, useState } from 'react';
import { Form, Link, redirect, useNavigate } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import {
  CreateLinkDialog,
  DeleteLinkDialog,
  EditLinkDialog,
  QrCodeDialog,
} from '../components/links/LinkDialogs.tsx';
import { DashboardTiles } from '../components/links/DashboardTiles.tsx';
import { LinkPreview } from '../components/links/LinkPreview.tsx';
import { useCopyLink } from '../components/links/useCopyLink.ts';
import { ledgerShortcutKeys, useLedgerShortcuts } from '../components/links/useLedgerShortcuts.ts';
import { RouterLink, StayingLink } from '../components/RouterLink.tsx';
import { VerificationNotice } from '../components/VerificationNotice.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { useHydrated } from '../lib/hydrated.ts';
import { onSelectKeyDown } from '../lib/select-keys.ts';
import { useTranslator } from '../lib/i18n.ts';
import { linkListHref } from '../lib/link-list.ts';
import { displayAddress } from '../lib/link-view.ts';
import {
  aliasMaxLength,
  linkSorts,
  linkStateFilters,
  linkTitleMaxLength,
  parseLinkListQuery,
  shortLinkPrefix,
  targetUrlMaxLength,
  toLinkView,
} from '../lib/links.server.ts';
import { requireAuthServices, requireUser } from '../lib/session.server.ts';
import styles from './home.module.css';
import formStyles from './links.module.css';

import type { LinkStateFilter } from '@kandlink/core';
import type { LedgerRow } from '@kandlink/ui';
import type { MouseEvent } from 'react';
import type { Route } from './+types/home';

export async function loader({ request, context }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const { searchParams } = new URL(request.url);
  const query = parseLinkListQuery(Object.fromEntries(searchParams));
  // The search of the navigation takes an address to shorten as well as a search term.
  if (query.search !== null && /^https?:\/\//i.test(query.search)) {
    return redirect(`/links/new?url=${encodeURIComponent(query.search)}`);
  }
  const now = new Date();
  // How many links each filter shows, regardless of the search term.
  const count = async (state: LinkStateFilter) =>
    (
      await services.links.listSlice(user, {
        search: null,
        state,
        sort: 'newest',
        offset: 0,
        limit: 1,
      })
    ).total;
  const [page, all, active, expired, disabled, blocked, allTime, month] = await Promise.all([
    services.links.list(user, query),
    count('all'),
    count('active'),
    count('expired'),
    count('disabled'),
    count('blocked'),
    services.statistics.overview(user, 'all'),
    services.statistics.overview(user, '30d'),
  ]);
  const stateCounts = { all, active, expired, disabled, blocked };
  const daily = month.buckets.map((bucket) => bucket.clicks);
  const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
  const last7 = sum(daily.slice(-7));
  const before7 = sum(daily.slice(-14, -7));
  return {
    brandName: siteConfig.brand.name,
    username: user.username,
    // The address is shown to its owner only, so they can spot a typo.
    unverifiedEmail: user.emailVerifiedAt === null ? user.email : null,
    verificationSent: searchParams.get('verification') === 'sent',
    aliasPrefix: shortLinkPrefix(),
    limits: { targetUrl: targetUrlMaxLength, alias: aliasMaxLength, title: linkTitleMaxLength },
    deleted: searchParams.get('deleted') === '1',
    params: { search: query.search ?? '', state: query.state, sort: query.sort },
    filtered: query.search !== null || query.state !== 'all',
    filters: linkStateFilters,
    sorts: linkSorts,
    page: page.page,
    pageCount: page.pageCount,
    pageSize: page.pageSize,
    total: page.total,
    stateCounts,
    tiles: {
      totalClicks: allTime.clicks,
      last7,
      change: before7 === 0 ? null : Math.round(((last7 - before7) / before7) * 100),
      activeLinks: stateCounts.active,
      trend: daily,
    },
    links: page.links.map((link) => ({
      ...toLinkView(link, now),
      clicks: link.clicks,
      trend: link.trend,
    })),
  };
}

type DashboardLink = Route.ComponentProps['loaderData']['links'][number];

/** The dialog that is open, if any. Each one has a page of its own as fallback. */
type OpenDialog =
  | { readonly kind: 'new' }
  | { readonly kind: 'edit'; readonly link: DashboardLink }
  | { readonly kind: 'qr'; readonly link: DashboardLink }
  | { readonly kind: 'delete'; readonly link: DashboardLink };

/**
 * Where the focus goes back to when a dialog closes: the element that opened it, or, for an
 * item of a row menu (which is closed by then), the menu's button.
 */
function returnTarget(element: Element | null): HTMLElement | null {
  const popover = element?.closest('[popover]');
  if (popover instanceof HTMLElement && popover.id !== '') {
    return document.querySelector<HTMLElement>(`[popovertarget="${CSS.escape(popover.id)}"]`);
  }
  return element instanceof HTMLElement ? element : null;
}

function closeOwningPopover(element: HTMLElement) {
  element.closest<HTMLElement>('[popover]')?.hidePopover();
}

/** From this width on, the selected link is previewed next to the ledger. */
const previewMedia = '(width >= 64rem)';

/**
 * The row that a click on the ledger selects: a primary click on a wide screen, anywhere in
 * the row except on its links, buttons and menu (those keep doing what they do), and not the
 * end of selecting text.
 */
function clickedRow(event: MouseEvent<HTMLElement>): Element | null {
  const { target } = event;
  if (
    event.button !== 0 ||
    !(target instanceof Element) ||
    target.closest('a, button, input, select, textarea, label, summary, [popover]') !== null ||
    (window.getSelection()?.toString() ?? '') !== '' ||
    !window.matchMedia(previewMedia).matches
  ) {
    return null;
  }
  return target.closest('tbody tr');
}

/**
 * The dashboard: the user's links as a ledger with clicks and a 14-day trend, with search,
 * filter, sorting and pages. Every option is part of the URL, so it works without
 * JavaScript and can be bookmarked. With JavaScript, creating, editing and the QR code open
 * in dialogs (bottom sheets on phones), short links can be copied, and keyboard shortcuts
 * work; without it the same links lead to pages.
 */
export default function Home({ loaderData }: Route.ComponentProps) {
  const { t, formatNumber } = useTranslator();
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="links"
      pageTitle={t('home.title')}
      linkCount={formatNumber(loaderData.stateCounts.all)}
    >
      <Dashboard loaderData={loaderData} />
    </AppShell>
  );
}

/** The content of the dashboard, inside the app frame so that it can show toasts. */
function Dashboard({ loaderData }: Pick<Route.ComponentProps, 'loaderData'>) {
  const { t, formatNumber } = useTranslator();
  const hydrated = useHydrated();
  const copy = useCopyLink();
  const navigate = useNavigate();
  const { params, links } = loaderData;
  const verified = loaderData.unverifiedEmail === null;

  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  // Nothing is selected on load; a click or the keys choose a link, Escape closes it again.
  const [picked, setPicked] = useState<string | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const ledgerRef = useRef<HTMLDivElement>(null);

  // Safari does not focus links and buttons on click, so a click passes its element.
  const openDialog = (next: OpenDialog, opener: Element | null = document.activeElement) => {
    openerRef.current = returnTarget(opener);
    setDialog(next);
  };
  const closeDialog = () => {
    setDialog(null);
  };
  // The page behind a modal dialog is inert, so the focus can only go back once it is gone.
  useEffect(() => {
    if (dialog === null) {
      openerRef.current?.focus();
      openerRef.current = null;
    }
  }, [dialog]);
  /** For links that open a dialog instead of their page once JavaScript runs. */
  const openFromLink = (next: OpenDialog) => (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    closeOwningPopover(event.currentTarget);
    openDialog(next, event.currentTarget);
  };
  const linkById = (id: string) => links.find((link) => link.id === id);
  // A choice that is not on this page any more (another filter, page or search) is no selection.
  const selectedLink = typeof picked === 'string' ? linkById(picked) : undefined;
  const selectedId = selectedLink?.id ?? null;

  // Escape closes the preview, unless a dialog or a menu takes it first.
  useEffect(() => {
    if (selectedId === null) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        document.querySelector('dialog[open], :popover-open') === null
      ) {
        setPicked(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [selectedId]);

  useLedgerShortcuts({
    ledger: ledgerRef,
    linkIds: links.map((link) => link.id),
    selectedId,
    onSelect: setPicked,
    onSearch: () => {
      // Two search fields exist, one in the strip and one in the phone header: the one that
      // is shown (the other is not displayed, so it has no layout box).
      [...document.querySelectorAll<HTMLInputElement>('input[name="q"]')]
        .find((input) => input.getClientRects().length > 0)
        ?.focus();
    },
    onNew: verified
      ? () => {
          openDialog({ kind: 'new' });
        }
      : undefined,
    onCopy: (id) => {
      const link = linkById(id);
      if (link !== undefined) {
        copy(link);
      }
    },
    onEdit: (id) => {
      const link = linkById(id);
      // A blocked link cannot be changed; its owner can only delete it.
      if (link !== undefined && link.state !== 'blocked') {
        openDialog({ kind: 'edit', link });
      }
    },
  });

  const rows: LedgerRow[] = links.map((link) => ({
    id: link.id,
    code: link.code,
    href: `/links/${link.id}`,
    target: displayAddress(link.targetUrl),
    title: link.title,
    clicks: formatNumber(link.clicks),
    trend: link.trend,
    selected: link.id === selectedId,
    ...(link.state === 'active'
      ? {}
      : { status: { status: link.state, label: t(`links.states.${link.state}`) } }),
    actions: (
      <Menu label={t('links.list.actions', { code: link.code })}>
        <MenuLinkItem href={`/links/${link.id}`} linkComponent={RouterLink}>
          {t('links.list.open')}
        </MenuLinkItem>
        {hydrated ? (
          <MenuItem
            type="button"
            shortcut={ledgerShortcutKeys.copy}
            onClick={() => {
              copy(link);
            }}
          >
            {t('links.copy.label')}
          </MenuItem>
        ) : null}
        <MenuLinkItem
          href={`/links/${link.id}#qr`}
          linkComponent={RouterLink}
          onClick={openFromLink({ kind: 'qr', link })}
        >
          {t('links.qr.menu')}
        </MenuLinkItem>
        {link.state === 'blocked' ? null : (
          <MenuLinkItem
            href={`/links/${link.id}/edit`}
            linkComponent={RouterLink}
            onClick={openFromLink({ kind: 'edit', link })}
            {...(hydrated ? { shortcut: ledgerShortcutKeys.edit } : {})}
          >
            {t('links.list.edit')}
          </MenuLinkItem>
        )}
        <MenuLinkItem
          href={`/links/${link.id}/delete`}
          linkComponent={RouterLink}
          onClick={openFromLink({ kind: 'delete', link })}
          tone="destructive"
        >
          {t('links.list.delete')}
        </MenuLinkItem>
      </Menu>
    ),
  }));

  const empty = loaderData.total === 0 && !loaderData.filtered;

  return (
    <>
      <div className={styles.head}>
        <h1 className={styles.title}>{t('home.title')}</h1>
        {verified && !empty ? (
          <ButtonLink
            href="/links/new"
            linkComponent={RouterLink}
            onClick={openFromLink({ kind: 'new' })}
            {...(hydrated ? { 'aria-keyshortcuts': ledgerShortcutKeys.newLink } : {})}
          >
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
      {empty ? null : <DashboardTiles tiles={loaderData.tiles} />}
      {empty ? (
        <EmptyState
          title={t('links.list.emptyTitle')}
          action={
            verified ? (
              <ButtonLink
                href="/links/new"
                linkComponent={RouterLink}
                onClick={openFromLink({ kind: 'new' })}
              >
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
            <div className={styles.filters}>
              <SegmentedNav
                label={t('links.list.filterLabel')}
                variant="pills"
                items={loaderData.filters.map((state) => ({
                  id: state,
                  href: linkListHref({ ...params, state }),
                  label: t(`links.list.filters.${state}`),
                  count: formatNumber(loaderData.stateCounts[state]),
                  current: params.state === state,
                }))}
                linkComponent={StayingLink}
              />
            </div>
            <div className={styles.toolbarEnd}>
              <Form
                method="get"
                action="/"
                className={styles.sortForm}
                preventScrollReset
                onSubmit={(event) => {
                  event.preventDefault();
                  void navigate(listHrefFromForm(event.currentTarget), {
                    preventScrollReset: true,
                  });
                }}
              >
                {params.search === '' ? null : (
                  <input type="hidden" name="q" value={params.search} />
                )}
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
                  onKeyDown={onSelectKeyDown}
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
            </div>
          </search>
          {/* The visible count is the page range in the ledger's footer; this is the total. */}
          <p className="visually-hidden">{t('links.list.results', { count: loaderData.total })}</p>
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
            <div className={cx(styles.workspace, selectedLink !== undefined && styles.withPreview)}>
              {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- A click in a row selects it for the preview; on the keyboard, j and k do the same. */}
              <div
                ref={ledgerRef}
                className={cx(styles.ledger, hydrated && styles.selectable)}
                onClick={(event) => {
                  const row = clickedRow(event);
                  const rows = [...(ledgerRef.current?.querySelectorAll('tbody tr') ?? [])];
                  const id = row === null ? undefined : links[rows.indexOf(row)]?.id;
                  if (id !== undefined) {
                    setPicked(selectedId === id ? null : id);
                  }
                }}
              >
                <LinkLedger
                  animationKey={`${params.state}/${params.sort}/${params.search}/${String(loaderData.page)}`}
                  caption={t('links.list.title')}
                  columns={{
                    code: t('links.list.columns.code'),
                    target: t('links.list.columns.target'),
                    trend: t('links.list.columns.trend'),
                    clicks: t('links.list.columns.clicks'),
                    actions: t('links.list.columns.actions'),
                  }}
                  rows={rows}
                  footer={
                    <>
                      <p className={styles.range}>
                        {t('links.list.range', {
                          from: formatNumber((loaderData.page - 1) * loaderData.pageSize + 1),
                          to: formatNumber(
                            (loaderData.page - 1) * loaderData.pageSize + links.length,
                          ),
                          total: formatNumber(loaderData.total),
                        })}
                      </p>
                      {loaderData.pageCount > 1 ? (
                        <nav aria-label={t('links.list.pagination')} className={styles.pagination}>
                          <PageLink
                            to={linkListHref(params, loaderData.page - 1)}
                            rel="prev"
                            label={t('links.list.previous')}
                            enabled={loaderData.page > 1}
                          >
                            ←
                          </PageLink>
                          <p className="visually-hidden">
                            {t('links.list.pageOf', {
                              page: formatNumber(loaderData.page),
                              count: formatNumber(loaderData.pageCount),
                            })}
                          </p>
                          <PageLink
                            to={linkListHref(params, loaderData.page + 1)}
                            rel="next"
                            label={t('links.list.next')}
                            enabled={loaderData.page < loaderData.pageCount}
                          >
                            →
                          </PageLink>
                        </nav>
                      ) : null}
                    </>
                  }
                  linkComponent={RouterLink}
                />
              </div>
              {selectedLink === undefined ? null : (
                <LinkPreview
                  key={selectedLink.id}
                  link={selectedLink}
                  onCopy={() => {
                    copy(selectedLink);
                  }}
                  onClose={() => {
                    setPicked(null);
                  }}
                />
              )}
            </div>
          )}
        </section>
      )}
      {dialog?.kind === 'new' ? (
        <CreateLinkDialog
          onClose={closeDialog}
          aliasPrefix={loaderData.aliasPrefix}
          limits={loaderData.limits}
        />
      ) : null}
      {dialog?.kind === 'edit' ? (
        <EditLinkDialog onClose={closeDialog} link={dialog.link} limits={loaderData.limits} />
      ) : null}
      {dialog?.kind === 'delete' ? (
        <DeleteLinkDialog onClose={closeDialog} link={dialog.link} />
      ) : null}
      {dialog?.kind === 'qr' ? <QrCodeDialog onClose={closeDialog} link={dialog.link} /> : null}
    </>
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

/**
 * One of the two paging arrows below the ledger. Without a page in that direction it is shown
 * but is not a link, so the pair stays in place.
 */
function PageLink({
  to,
  rel,
  label,
  enabled,
  children,
}: {
  readonly to: string;
  readonly rel: 'prev' | 'next';
  readonly label: string;
  readonly enabled: boolean;
  readonly children: string;
}) {
  if (!enabled) {
    return (
      <span className={styles.pageLink} aria-hidden="true">
        {children}
      </span>
    );
  }
  return (
    <Link to={to} rel={rel} aria-label={label} className={styles.pageLink}>
      {children}
    </Link>
  );
}
