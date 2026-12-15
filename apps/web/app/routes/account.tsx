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
  const pendingEmail = await services.emailChange.pending(user);
  const apiKeys = await services.apiKeys.list(user);
  const query = new URL(request.url).searchParams;
  return {
    brandName: siteConfig.brand.name,
    username: user.username,
    // Shown to its owner only.
    email: user.email,
    pendingEmail: pendingEmail?.newEmail ?? null,
    sessionCount: sessions.length,
    apiKeyCount: apiKeys.length,
    isAdmin: user.role === 'admin',
    // Set by the password and username changes, which redirect here.
    passwordChanged: query.get('password') === 'changed',
    usernameChanged: query.get('username') === 'changed',
  };
}

/**
 * The account overview: who is signed in, the ways to change the name, the address and the
 * password, to see the signed-in devices, to download or delete the data, and the way out.
 * Each change has a page of its own, so every form works without JavaScript and shows its
 * errors next to its fields.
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
      {loaderData.passwordChanged || loaderData.usernameChanged ? (
        <p role="status" className={formStyles.status}>
          {t(loaderData.passwordChanged ? 'account.password.done' : 'account.changeUsername.done')}
        </p>
      ) : null}
      <dl className={styles.facts}>
        <div>
          <dt>{t('account.username')}</dt>
          <dd className={styles.mono} translate="no">
            {loaderData.username}
          </dd>
          <dd>
            <Link to="/account/username" className={cx(styles.settingLink, 'text-action')}>
              {t('account.changeUsername.link')}
            </Link>
          </dd>
        </div>
        <div>
          <dt>{t('account.email')}</dt>
          <dd className={styles.mono} translate="no">
            {loaderData.email}
          </dd>
          {loaderData.pendingEmail === null ? null : (
            <dd className={styles.body}>
              {t('account.changeEmail.overviewPending', { newEmail: loaderData.pendingEmail })}
            </dd>
          )}
          <dd>
            <Link to="/account/email" className={cx(styles.settingLink, 'text-action')}>
              {t('account.changeEmail.link')}
            </Link>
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
      {loaderData.isAdmin ? (
        <section className={styles.section} aria-labelledby="admin-title">
          <h2 id="admin-title" className={styles.sectionTitle}>
            {t('admin.overviewTitle')}
          </h2>
          <div className={styles.setting}>
            <Link to="/admin" className={cx(styles.settingLink, 'text-action')}>
              {t('admin.overviewLink')}
            </Link>
            <p className={styles.body}>{t('admin.overviewBody')}</p>
          </div>
          <div className={styles.setting}>
            <Link to="/admin/reports" className={cx(styles.settingLink, 'text-action')}>
              {t('admin.reports.overviewLink')}
            </Link>
            <p className={styles.body}>{t('admin.reports.overviewBody')}</p>
          </div>
          <div className={styles.setting}>
            <Link to="/admin/domains" className={cx(styles.settingLink, 'text-action')}>
              {t('admin.domains.overviewLink')}
            </Link>
            <p className={styles.body}>{t('admin.domains.overviewBody')}</p>
          </div>
        </section>
      ) : null}
      <section className={styles.section} aria-labelledby="api-title">
        <h2 id="api-title" className={styles.sectionTitle}>
          {t('account.apiKeys.overviewTitle')}
        </h2>
        <div className={styles.setting}>
          <Link to="/account/api-keys" className={cx(styles.settingLink, 'text-action')}>
            {t('account.apiKeys.link')}
          </Link>
          <p className={styles.body}>
            {loaderData.apiKeyCount === 0
              ? t('account.apiKeys.none')
              : t('account.apiKeys.summary', { count: loaderData.apiKeyCount })}
          </p>
        </div>
      </section>
      <section id="data" className={styles.section} aria-labelledby="data-title">
        <h2 id="data-title" className={styles.sectionTitle}>
          {t('account.dataTitle')}
        </h2>
        <p className={styles.body}>{t('account.export.body')}</p>
        {/* A full page request: the browser saves the file, and this page stays as it is. */}
        <Form method="post" action="/account/export" reloadDocument>
          <CsrfField />
          <Button type="submit" variant="secondary">
            {t('account.export.submit')}
          </Button>
        </Form>
        <div className={styles.setting}>
          <Link to="/account/delete" className={cx(styles.settingLink, 'text-action')}>
            {t('account.delete.link')}
          </Link>
          <p className={styles.body}>{t('account.delete.overview')}</p>
        </div>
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
