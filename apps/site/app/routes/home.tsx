import { ButtonLink } from '@kandlink/ui';

import { PageMeta } from '../components/PageMeta.tsx';
import { SiteLayout } from '../components/SiteLayout.tsx';
import { useTranslator } from '../lib/i18n.ts';
import { useSite } from '../lib/site.ts';
import styles from './home.module.css';

/**
 * The start page: what the product does and the way into the app.
 */
export default function Home() {
  const { t } = useTranslator();
  const site = useSite();
  return (
    <SiteLayout width="wide">
      <PageMeta path="/" />
      <section className={styles.intro} aria-labelledby="home-title">
        <h1 id="home-title" className={styles.title}>
          {t('site.home.title')}
        </h1>
        <p className={styles.lead}>{t('site.home.lead')}</p>
        <div className={styles.actions}>
          <ButtonLink href={site.links.signUp}>{t('site.home.signUp')}</ButtonLink>
          <ButtonLink href={site.links.signIn} variant="secondary">
            {t('site.home.signIn')}
          </ButtonLink>
        </div>
      </section>
    </SiteLayout>
  );
}
