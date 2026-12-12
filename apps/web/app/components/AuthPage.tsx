import { Wordmark } from '@kandlink/ui';
import { useRouteLoaderData } from 'react-router';

import { PreferencesForm } from './PreferencesForm.tsx';
import styles from './AuthPage.module.css';

import type { loader as rootLoader } from '../root.tsx';
import type { ReactNode } from 'react';

export interface AuthPageProps {
  /** Page heading, also used for the document title. */
  readonly title: string;
  readonly children: ReactNode;
  /** A line below the form, e.g. the link to the other form. */
  readonly footer?: ReactNode;
}

/**
 * Shell of the pages for signed-out visitors: wordmark, one form, and the language and
 * theme switchers, which must be reachable before signing in. Mobile first: one column
 * that simply stays narrow on large screens.
 */
export function AuthPage({ title, children, footer }: AuthPageProps) {
  const brandName = useRouteLoaderData<typeof rootLoader>('root')?.brandName;
  return (
    <main className={styles.page}>
      <title>{brandName === undefined ? title : `${title} · ${brandName}`}</title>
      {brandName === undefined ? null : (
        <a href="/" className={styles.brand}>
          <Wordmark name={brandName} size="md" />
        </a>
      )}
      <section className={styles.panel} aria-labelledby="auth-title">
        <h1 id="auth-title" className={styles.title}>
          {title}
        </h1>
        {children}
        {footer === undefined ? null : <p className={styles.footer}>{footer}</p>}
      </section>
      <PreferencesForm className={styles.preferences} />
    </main>
  );
}
