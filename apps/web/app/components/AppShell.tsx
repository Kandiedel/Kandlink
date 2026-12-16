import { cx, TabBar, TicketNav, ToastProvider, Wordmark } from '@kandlink/ui';
import { Link, useRouteLoaderData } from 'react-router';

import { useTranslator } from '../lib/i18n.ts';
import styles from './AppShell.module.css';
import { NavSearch } from './NavSearch.tsx';
import { RouterLink } from './RouterLink.tsx';
import { SiteFooter } from './SiteFooter.tsx';

import type { loader as rootLoader } from '../root.tsx';
import type { AppNavItem } from '@kandlink/ui';
import type { ReactNode } from 'react';

/** The sections of the app. Settings are the account pages, apart from the API keys. */
export type AppSection = 'links' | 'stats' | 'apiKeys' | 'account';

export interface AppShellProps {
  readonly brandName: string;
  readonly username: string;
  /** The page's own title, in front of the brand name in the browser tab. */
  readonly pageTitle: string;
  /** The section the page belongs to, marked as current in the navigation. */
  readonly section: AppSection;
  readonly children: ReactNode;
}

/**
 * Frame of the pages for signed-in users, as wide as the website's start page (about 88 % of
 * the window, at most 1920 px). From `lg` the ticket strip on top holds brand, sections,
 * search and account. Below it a slim header holds the brand and the search, and the tab bar
 * sits between the page and the footer: it stays at the bottom of the screen while the page
 * scrolls, and rests above the footer at the end of it. The footer is the website's.
 * The pages inside can show toasts (for example "Copied"), which appear above the tab bar.
 */
export function AppShell({ brandName, username, pageTitle, section, children }: AppShellProps) {
  const { t, formatNumber } = useTranslator();
  // The number of links is the same on every page; the root loader counts them.
  const linkCount = useRouteLoaderData<typeof rootLoader>('root')?.linkCount ?? null;
  const items: AppNavItem[] = [
    {
      id: 'links',
      href: '/',
      label: t('nav.links'),
      current: section === 'links',
      ...(linkCount === null ? {} : { count: formatNumber(linkCount) }),
    },
    { id: 'stats', href: '/stats', label: t('nav.stats'), current: section === 'stats' },
    {
      id: 'apiKeys',
      href: '/account/api-keys',
      label: t('nav.apiKeys'),
      current: section === 'apiKeys',
    },
    { id: 'account', href: '/account', label: t('nav.settings'), current: section === 'account' },
  ];
  const brand = (
    <Link to="/" className={styles.brand}>
      <Wordmark name={brandName} size="md" />
    </Link>
  );
  return (
    <ToastProvider>
      <div className={styles.shell}>
        <title>{`${pageTitle} · ${brandName}`}</title>
        <TicketNav
          label={t('nav.label')}
          items={items}
          brand={brand}
          search={<NavSearch />}
          account={
            <Link to="/account" className={styles.user} translate="no">
              {username}
            </Link>
          }
          linkComponent={RouterLink}
        />
        <header className={styles.mobileHeader}>
          {brand}
          <NavSearch className={styles.mobileSearch} />
        </header>
        <main className={styles.main}>{children}</main>
        <TabBar
          label={t('nav.label')}
          items={items}
          linkComponent={RouterLink}
          className={cx(styles.bar)}
        />
        <SiteFooter />
      </div>
    </ToastProvider>
  );
}
