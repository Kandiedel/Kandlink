import { Wordmark } from '@kandlink/ui';

import { PreferencesForm } from '../components/PreferencesForm.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import styles from './home.module.css';

import type { Route } from './+types/home';

export function loader() {
  return { brandName: siteConfig.brand.name };
}

export function meta({ loaderData }: Route.MetaArgs): Route.MetaDescriptors {
  return [{ title: loaderData.brandName }];
}

/** Start page of the app. Sign-in and the dashboard replace its content in later steps. */
export default function Home({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslator();
  return (
    <main className={styles.page}>
      <h1 className={styles.brand}>
        <Wordmark name={loaderData.brandName} size={32} />
      </h1>
      <section className={styles.panel} aria-labelledby="preferences-title">
        <h2 id="preferences-title" className={styles.title}>
          {t('preferences.title')}
        </h2>
        <PreferencesForm className={styles.forms} />
      </section>
    </main>
  );
}
