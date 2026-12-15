import {
  ButtonLink,
  Button,
  EmptyState,
  LinkLedger,
  Menu,
  MenuItem,
  MenuLinkItem,
  SearchField,
  SegmentedNav,
  SelectField,
  cx,
} from '@kandlink/ui';
import { useEffect, useRef, useState } from 'react';
import { Form, Link, useNavigate } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import {
  CreateLinkDialog,
  EditLinkDialog,
  QrCodeDialog,
  ShortcutsDialog,
} from '../components/links/LinkDialogs.tsx';
import { LinkPreview } from '../components/links/LinkPreview.tsx';
import { useCopyLink } from '../components/links/useCopyLink.ts';
import { ledgerShortcutKeys, useLedgerShortcuts } from '../components/links/useLedgerShortcuts.ts';
import { RouterLink, StayingLink } from '../components/RouterLink.tsx';
import { VerificationNotice } from '../components/VerificationNotice.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { useHydrated } from '../lib/hydrated.ts';
import { useTranslator } from '../lib/i18n.ts';
import { linkListHref } from '../lib/link-list.ts';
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

import type { LedgerRow } from '@kandlink/ui';
import type { ChangeEvent, MouseEvent } from 'react';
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
    aliasPrefix: shortLinkPrefix(),
    limits: { targetUrl: targetUrlMaxLength, alias: aliasMaxLength, title: linkTitleMaxLength },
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

type DashboardLink = Route.ComponentProps['loaderData']['links'][number];

/** The dialog that is open, if any. Each one has a page of its own as fallback. */
type OpenDialog =
  | { readonly kind: 'new' }
  | { readonly kind: 'edit'; readonly link: DashboardLink }
  | { readonly kind: 'qr'; readonly link: DashboardLink }
  | { readonly kind: 'shortcuts' };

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
  const { t } = useTranslator();
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="links"
      pageTitle={t('home.title')}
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
  const search = useLiveSearch(params.search);
  const verified = loaderData.unverifiedEmail === null;

  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const ledgerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLFormElement>(null);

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
  const selectedLink = selectedId === null ? undefined : linkById(selectedId);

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
        setSelectedId(null);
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
    onSelect: setSelectedId,
    onSearch: () => {
      searchRef.current?.querySelector<HTMLInputElement>('input[name="q"]')?.focus();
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
    onHelp: () => {
      openDialog({ kind: 'shortcuts' });
    },
  });

  const rows: LedgerRow[] = links.map((link) => ({
    id: link.id,
    code: link.code,
    href: `/links/${link.id}`,
    target: link.targetUrl,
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
            <Form
              ref={searchRef}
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
              <SearchField
                name="q"
                label={t('links.list.searchLabel')}
                placeholder={t('links.list.searchPlaceholder')}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="search"
                // The key appears once the shortcut works, that is with JavaScript.
                shortcut={ledgerShortcutKeys.search}
                shortcutActive={hydrated}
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
          <div className={styles.resultsBar}>
            <p className={styles.results}>{t('links.list.results', { count: loaderData.total })}</p>
            {hydrated ? (
              <div className={styles.shortcutsButton}>
                <Button
                  type="button"
                  variant="secondary"
                  aria-keyshortcuts={ledgerShortcutKeys.help}
                  onClick={(event) => {
                    openDialog({ kind: 'shortcuts' }, event.currentTarget);
                  }}
                >
                  {t('links.shortcuts.button')}
                </Button>
              </div>
            ) : null}
          </div>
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
                    setSelectedId((current) => (current === id ? null : id));
                  }
                }}
              >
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
              </div>
              {selectedLink === undefined ? null : (
                <LinkPreview
                  link={selectedLink}
                  onCopy={() => {
                    copy(selectedLink);
                  }}
                  onClose={() => {
                    setSelectedId(null);
                  }}
                />
              )}
            </div>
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
      {dialog?.kind === 'qr' ? <QrCodeDialog onClose={closeDialog} link={dialog.link} /> : null}
      {dialog?.kind === 'shortcuts' ? <ShortcutsDialog onClose={closeDialog} /> : null}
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
