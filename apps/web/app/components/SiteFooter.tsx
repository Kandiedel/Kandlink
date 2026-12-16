import { cx, LogoMark } from '@kandlink/ui';
import { useRouteLoaderData } from 'react-router';

import { useTranslator } from '../lib/i18n.ts';
import { FooterPreferences } from './FooterPreferences.tsx';
import styles from './SiteFooter.module.css';

import type { loader as rootLoader } from '../root.tsx';

/**
 * The website's footer: the mark and a line, then docs, legal pages, API, language, theme
 * and the parent brand. The same figure as apps/site SiteLayout, so the signed-out pages and
 * the app end like the website does. The links go to the website, which serves those pages.
 */
export function SiteFooter({ className }: { readonly className?: string | undefined }) {
  const { t, locale } = useTranslator();
  const root = useRouteLoaderData<typeof rootLoader>('root');
  // Without root data (an error before the root loader ran) the links stay on this origin.
  const siteUrl = (path: string) =>
    root === undefined ? path : new URL(path, root.site.origin).href;
  return (
    <footer className={cx(styles.footer, className)}>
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
  );
}
