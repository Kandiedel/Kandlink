import { LogoMark, Wordmark } from '@kandlink/ui';
import { Link } from 'react-router';

import { useSite } from '../lib/site.ts';
import { useTranslator } from '../lib/i18n.ts';
import { PreferencesForm } from './PreferencesForm.tsx';
import styles from './SiteLayout.module.css';

import type { ReactNode } from 'react';

/**
 * Frame of every page of the website. No navigation bar: the header holds the brand, a line
 * that runs into a point (the junction of the logo) and the one way into the app. The footer
 * repeats the figure quietly: the mark, a line, then docs, legal pages, API, language, theme
 * and the parent brand in one row.
 */
export function SiteLayout({
  children,
  width = 'default',
}: {
  readonly children: ReactNode;
  /**
   * `wide` uses about 88 % of the window (at most 1920 px of content) instead of the
   * 1280 px container; for now only the start page.
   */
  readonly width?: 'default' | 'wide';
}) {
  const { t, locale } = useTranslator();
  const site = useSite();
  return (
    <div
      className={[styles.layout, width === 'wide' ? styles.wide : undefined]
        .filter(Boolean)
        .join(' ')}
    >
      <header className={styles.header}>
        <Link
          to="/"
          className={styles.brand}
          aria-label={t('site.header.home', { brand: site.brandName })}
        >
          <Wordmark name={site.brandName} size="md" />
        </Link>
        <span className={styles.junction} aria-hidden="true" />
        <a href={site.links.signIn} className={styles.signIn}>
          {t('site.header.signIn')}
        </a>
      </header>
      <main className={styles.main}>{children}</main>
      <footer className={styles.footer}>
        <div className={styles.footerBrand} aria-hidden="true">
          <LogoMark className={styles.footerMark} />
          <span className={styles.footerLine} />
        </div>
        <div className={styles.footerItems}>
          <nav aria-label={t('site.footer.label')}>
            <ul className={styles.footerLinks}>
              {/* Docs and the API reference arrive with the docs (step 19). */}
              <li>
                <Link to="/docs">{t('site.footer.docs')}</Link>
              </li>
              <li>
                <Link to="/privacy">{t('site.footer.privacy')}</Link>
              </li>
              <li>
                <Link to="/imprint">{t('site.footer.imprint')}</Link>
              </li>
              <li>
                <Link to="/docs/api">{t('site.footer.api')}</Link>
              </li>
            </ul>
          </nav>
          <PreferencesForm />
          <p className={styles.parent} lang={locale === 'en' ? undefined : 'en'}>
            <a href={site.parentUrl}>{t('site.footer.parent', { parent: site.parentName })}</a>
          </p>
        </div>
      </footer>
    </div>
  );
}
