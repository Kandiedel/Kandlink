import { Button } from '@kandlink/ui';
import { Form } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { requireUser } from '../lib/session.server.ts';
import styles from './account.module.css';

import type { Route } from './+types/account';

export function loader({ request, context }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  return {
    brandName: siteConfig.brand.name,
    username: user.username,
    // Shown to its owner only.
    email: user.email,
  };
}

/**
 * The account section: who is signed in and the way out. Changing email, username and
 * password, sessions, data export and deletion follow with the account settings (step 15).
 */
export default function Account({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslator();
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="account"
      pageTitle={t('account.title')}
    >
      <h1 className={styles.title}>{t('account.title')}</h1>
      <dl className={styles.facts}>
        <div>
          <dt>{t('account.username')}</dt>
          <dd className={styles.mono} translate="no">
            {loaderData.username}
          </dd>
        </div>
        <div>
          <dt>{t('account.email')}</dt>
          <dd className={styles.mono} translate="no">
            {loaderData.email}
          </dd>
        </div>
      </dl>
      <section className={styles.section} aria-labelledby="sign-out-title">
        <h2 id="sign-out-title" className={styles.sectionTitle}>
          {t('account.signOutTitle')}
        </h2>
        <p className={styles.body}>{t('account.signOutBody')}</p>
        <Form method="post" action="/logout">
          <CsrfField />
          <Button type="submit" variant="secondary">
            {t('auth.signOut')}
          </Button>
        </Form>
      </section>
    </AppShell>
  );
}
