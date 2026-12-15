import { useRouteLoaderData } from 'react-router';

import styles from './AuthPage.module.css';
import { SiteFrame } from './SiteFrame.tsx';

import type { loader as rootLoader } from '../root.tsx';
import type { ReactNode } from 'react';

export interface AuthPageProps {
  /** Page heading, also used for the document title. */
  readonly title: string;
  readonly children: ReactNode;
  /** Lines below the form, e.g. the link to the other form. */
  readonly footer?: ReactNode;
}

/**
 * Shell of the pages for signed-out visitors: the website's header and footer around one
 * card with the form. The card has the diagonal cut of the tickets, the heading on top and a
 * dashed tear below it. It stays one narrow column on every screen and sits in the middle
 * of the wide frame; language and theme are in the footer, reachable before signing in.
 */
export function AuthPage({ title, children, footer }: AuthPageProps) {
  const brandName = useRouteLoaderData<typeof rootLoader>('root')?.brandName;
  return (
    <SiteFrame>
      <title>{brandName === undefined ? title : `${title} · ${brandName}`}</title>
      <section className={styles.card} aria-labelledby="auth-title">
        <div className={styles.inner}>
          <h1 id="auth-title" className={styles.title}>
            {title}
          </h1>
          <hr className={styles.tear} />
          <div className={styles.body}>
            {children}
            {footer === undefined ? null : <div className={styles.footer}>{footer}</div>}
          </div>
        </div>
      </section>
    </SiteFrame>
  );
}
