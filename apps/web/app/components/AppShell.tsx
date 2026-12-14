import { TabBar, TicketNav, ToastProvider, Wordmark } from '@kandlink/ui';
import { Link } from 'react-router';

import { useTranslator } from '../lib/i18n.ts';
import styles from './AppShell.module.css';
import { PreferencesForm } from './PreferencesForm.tsx';
import { RouterLink } from './RouterLink.tsx';

import type { AppNavItem } from '@kandlink/ui';
import type { ReactNode } from 'react';

/** The sections of the app. API keys and settings join in their steps. */
export type AppSection = 'links' | 'stats' | 'account';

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
 * Frame of the pages for signed-in users. From `lg` the ticket strip on top holds brand,
 * sections and account; below it a slim header holds the brand and the tab bar at the bottom
 * the sections, within thumb reach. Language and theme are at the end of every page. The
 * pages inside can show toasts (for example "Copied"), which appear above the tab bar.
 */
export function AppShell({ brandName, username, pageTitle, section, children }: AppShellProps) {
  const { t } = useTranslator();
  const items: AppNavItem[] = [
    { id: 'links', href: '/', label: t('nav.links'), current: section === 'links' },
    { id: 'stats', href: '/stats', label: t('nav.stats'), current: section === 'stats' },
    { id: 'account', href: '/account', label: t('nav.account'), current: section === 'account' },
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
          account={
            <Link
              to="/account"
              className={styles.user}
              aria-current={section === 'account' ? 'page' : undefined}
              translate="no"
            >
              {username}
            </Link>
          }
          linkComponent={RouterLink}
        />
        <header className={styles.mobileHeader}>{brand}</header>
        <main className={styles.main}>{children}</main>
        <footer className={styles.footer}>
          <PreferencesForm className={styles.preferences} />
        </footer>
        <TabBar label={t('nav.label')} items={items} linkComponent={RouterLink} />
      </div>
    </ToastProvider>
  );
}
