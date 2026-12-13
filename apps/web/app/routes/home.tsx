import { Button, EmptyState, Wordmark } from '@kandlink/ui';
import { Form } from 'react-router';

import { CsrfField } from '../components/CsrfField.tsx';
import { PreferencesForm } from '../components/PreferencesForm.tsx';
import { VerificationNotice } from '../components/VerificationNotice.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { requireUser } from '../lib/session.server.ts';
import styles from './home.module.css';

import type { Route } from './+types/home';

export function loader({ request, context }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  return {
    brandName: siteConfig.brand.name,
    username: user.username,
    // The address is shown to its owner only, so they can spot a typo.
    unverifiedEmail: user.emailVerifiedAt === null ? user.email : null,
    verificationSent: new URL(request.url).searchParams.get('verification') === 'sent',
  };
}

/**
 * Start page for signed-in users. The link list (step 11 and 13) and the app navigation
 * with its sections (step 13) replace the empty state and the plain header.
 */
export default function Home({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslator();
  return (
    <div className={styles.shell}>
      <title>{`${t('home.title')} · ${loaderData.brandName}`}</title>
      <header className={styles.header}>
        <a href="/" className={styles.brand}>
          <Wordmark name={loaderData.brandName} size="md" />
        </a>
        <section className={styles.account} aria-label={t('home.accountLabel')}>
          <p className={styles.user}>
            {t('home.signedInAs')} <span className={styles.username}>{loaderData.username}</span>
          </p>
          <Form method="post" action="/logout">
            <CsrfField />
            <Button type="submit" variant="secondary">
              {t('auth.signOut')}
            </Button>
          </Form>
        </section>
      </header>
      <main className={styles.main}>
        {loaderData.unverifiedEmail === null ? null : (
          <VerificationNotice
            email={loaderData.unverifiedEmail}
            sent={loaderData.verificationSent}
          />
        )}
        <h1 className={styles.title}>{t('home.title')}</h1>
        <EmptyState title={t('home.emptyTitle')}>{t('home.emptyBody')}</EmptyState>
      </main>
      <footer className={styles.footer}>
        <PreferencesForm className={styles.preferences} />
      </footer>
    </div>
  );
}
