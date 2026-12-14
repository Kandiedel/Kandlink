import { Button, Wordmark } from '@kandlink/ui';
import { Form } from 'react-router';

import { useTranslator } from '../lib/i18n.ts';
import styles from './AppShell.module.css';
import { CsrfField } from './CsrfField.tsx';
import { PreferencesForm } from './PreferencesForm.tsx';

import type { ReactNode } from 'react';

export interface AppShellProps {
  readonly brandName: string;
  readonly username: string;
  /** The page's own title, in front of the brand name in the browser tab. */
  readonly pageTitle: string;
  readonly children: ReactNode;
}

/**
 * Frame of the pages for signed-in users: brand, account and sign-out on top, language and
 * theme at the bottom. The app navigation with its sections replaces the header in step 13.
 */
export function AppShell({ brandName, username, pageTitle, children }: AppShellProps) {
  const { t } = useTranslator();
  return (
    <div className={styles.shell}>
      <title>{`${pageTitle} · ${brandName}`}</title>
      <header className={styles.header}>
        <a href="/" className={styles.brand}>
          <Wordmark name={brandName} size="md" />
        </a>
        <section className={styles.account} aria-label={t('home.accountLabel')}>
          <p className={styles.user}>
            {t('home.signedInAs')} <span className={styles.username}>{username}</span>
          </p>
          <Form method="post" action="/logout">
            <CsrfField />
            <Button type="submit" variant="secondary">
              {t('auth.signOut')}
            </Button>
          </Form>
        </section>
      </header>
      <main className={styles.main}>{children}</main>
      <footer className={styles.footer}>
        <PreferencesForm className={styles.preferences} />
      </footer>
    </div>
  );
}
