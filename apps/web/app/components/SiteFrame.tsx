import { LogoMark, Wordmark } from '@kandlink/ui';
import { useRouteLoaderData } from 'react-router';

import { useTranslator } from '../lib/i18n.ts';
import { FooterPreferences } from './FooterPreferences.tsx';
import styles from './SiteFrame.module.css';

import type { loader as rootLoader } from '../root.tsx';
import type { ReactNode } from 'react';

/**
 * The website's header and footer around the pages for signed-out visitors (sign in, sign
 * up, password reset), so leaving the website for the app does not feel like a different
 * product. The same figure as apps/site SiteLayout with `width="wide"`: brand, a line that
 * runs into a point, and the footer with docs, legal pages, API, language, theme and the
 * parent brand. Only the sign-in button is left out: these pages are the way in. The links
 * go to the website, which serves those pages.
 */
export function SiteFrame({ children }: { readonly children: ReactNode }) {
  const { t, locale } = useTranslator();
  const root = useRouteLoaderData<typeof rootLoader>('root');
  // Without root data (an error before the root loader ran) the links stay on this origin.
  const siteUrl = (path: string) =>
    root === undefined ? path : new URL(path, root.site.origin).href;
  const brandName = root?.brandName;
  return (
    <div className={styles.layout}>
      <header className={styles.header}>
        <a
          href={siteUrl('/')}
          className={styles.brand}
          aria-label={
            brandName === undefined ? undefined : t('site.header.home', { brand: brandName })
          }
        >
          {brandName === undefined ? null : <Wordmark name={brandName} size="md" />}
        </a>
        <span className={styles.junction} aria-hidden="true" />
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
              <li>
                <a href={siteUrl('/docs')}>{t('site.footer.docs')}</a>
              </li>
              <li>
                <a href={siteUrl('/privacy')}>{t('site.footer.privacy')}</a>
              </li>
              <li>
                <a href={siteUrl('/imprint')}>{t('site.footer.imprint')}</a>
              </li>
              <li>
                <a href={siteUrl('/docs/api')}>{t('site.footer.api')}</a>
              </li>
            </ul>
          </nav>
          <FooterPreferences />
          {root === undefined ? null : (
            <p className={styles.parent} lang={locale === 'en' ? undefined : 'en'}>
              <a href={root.site.parentUrl}>
                {t('site.footer.parent', { parent: root.site.parentName })}
              </a>
            </p>
          )}
        </div>
      </footer>
    </div>
  );
}
