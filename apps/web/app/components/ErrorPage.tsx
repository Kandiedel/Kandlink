import { Wordmark } from '@kandlink/ui';

import { useTranslator } from '../lib/i18n.ts';
import styles from './ErrorPage.module.css';

import type { ErrorView } from '../lib/errors.ts';

export interface ErrorPageProps extends ErrorView {
  /** Missing when the root loader itself failed. */
  readonly brandName: string | undefined;
}

/**
 * The 404 and error page. It links to the start page with a plain `<a>`: a full page load
 * recovers from any client state the error may have left behind.
 */
export function ErrorPage({ status, kind, brandName }: ErrorPageProps) {
  const { t } = useTranslator();
  const title = t(`errors.${kind}.title`);
  return (
    <main className={styles.page}>
      <title>{brandName === undefined ? title : `${title} · ${brandName}`}</title>
      {brandName === undefined ? null : (
        <a href="/" className={styles.brand}>
          <Wordmark name={brandName} size="md" />
        </a>
      )}
      <section className={styles.panel} aria-labelledby="error-title">
        <p className={styles.status}>{status}</p>
        <h1 id="error-title" className={styles.title}>
          {title}
        </h1>
        <p className={styles.body}>{t(`errors.${kind}.body`)}</p>
        <a href="/" className={styles.home}>
          {t('errors.home')}
        </a>
      </section>
    </main>
  );
}
