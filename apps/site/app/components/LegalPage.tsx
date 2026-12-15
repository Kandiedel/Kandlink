import { useTranslator } from '../lib/i18n.ts';
import styles from './LegalPage.module.css';
import { PageMeta } from './PageMeta.tsx';
import { SiteLayout } from './SiteLayout.tsx';

import type { ReactNode } from 'react';

export interface LegalPageProps {
  readonly title: string;
  readonly path: string;
  /** When the text last changed, as an ISO date (`YYYY-MM-DD`). */
  readonly updated: string;
  readonly children: ReactNode;
}

/**
 * Frame of the imprint and the privacy policy. Both are templates until the operator has
 * completed them, and the page says so above the text.
 */
export function LegalPage({ title, path, updated, children }: LegalPageProps) {
  const { t, locale } = useTranslator();
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${updated}T00:00:00Z`),
  );
  return (
    <SiteLayout>
      <PageMeta title={title} path={path} />
      <article className={styles.page} aria-labelledby="legal-title">
        <header className={styles.header}>
          <h1 id="legal-title" className={styles.title}>
            {title}
          </h1>
          <p className={styles.updated}>
            {t('site.legal.lastUpdated')}: <time dateTime={updated}>{date}</time>
          </p>
        </header>
        <aside className={styles.notice} aria-labelledby="legal-template">
          <p id="legal-template" className={styles.noticeTitle}>
            {t('site.legal.templateTitle')}
          </p>
          <p>{t('site.legal.templateNotice')}</p>
        </aside>
        <div className={styles.text}>{children}</div>
      </article>
    </SiteLayout>
  );
}

/**
 * A value only the operator can fill in, such as their name or address. It is shown in
 * brackets and set apart, so an incomplete page is obvious to everyone who reads it.
 */
export function Placeholder({ children }: { readonly children: ReactNode }) {
  const { t } = useTranslator();
  return (
    <span className={styles.placeholder}>
      [{children}: {t('site.legal.placeholder')}]
    </span>
  );
}
