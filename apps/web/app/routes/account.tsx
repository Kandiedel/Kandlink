import { Button, cx } from '@kandlink/ui';
import { Form, Link } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { currentSessionToken, requireAuthServices, requireUser } from '../lib/session.server.ts';
import styles from './account.module.css';
import formStyles from './links.module.css';

import type { Route } from './+types/account';

export async function loader({ request, context }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const sessions = await services.sessions.list(user.id, currentSessionToken(context));
  return {
    brandName: siteConfig.brand.name,
    username: user.username,
    // Shown to its owner only.
    email: user.email,
    sessionCount: sessions.length,
    // Set by the password change, which redirects here.
    passwordChanged: new URL(request.url).searchParams.get('password') === 'changed',
  };
}

/**
 * The account overview: who is signed in, the way to change the password and to see the
 * signed-in devices, and the way out. Each change has a page of its own, so every form works
 * without JavaScript and shows its errors next to its fields.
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
      {loaderData.passwordChanged ? (
        <p role="status" className={formStyles.status}>
          {t('account.password.done')}
        </p>
      ) : null}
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
      <section className={styles.section} aria-labelledby="security-title">
        <h2 id="security-title" className={styles.sectionTitle}>
          {t('account.securityTitle')}
        </h2>
        <ul className={styles.settings}>
          <li className={styles.setting}>
            <Link to="/account/password" className={cx(styles.settingLink, 'text-action')}>
              {t('account.password.link')}
            </Link>
            <p className={styles.body}>{t('account.password.overview')}</p>
          </li>
          <li className={styles.setting}>
            <Link to="/account/sessions" className={cx(styles.settingLink, 'text-action')}>
              {t('account.sessions.link')}
            </Link>
            <p className={styles.body}>
              {t('account.sessions.summary', { count: loaderData.sessionCount })}
            </p>
          </li>
        </ul>
      </section>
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
