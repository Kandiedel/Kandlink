import { AliasField, Button, EmptyState, TextField } from '@kandlink/ui';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { ExpiryField } from '../components/links/ExpiryField.tsx';
import { LinkBadges } from '../components/links/LinkBadges.tsx';
import { LocalDateTime } from '../components/links/LocalDateTime.tsx';
import { VerificationNotice } from '../components/VerificationNotice.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { linkErrorMessages } from '../lib/link-messages.ts';
import {
  aliasMaxLength,
  firstLinkErrors,
  isValidationError,
  linkErrorResponse,
  linkListLimit,
  linkTitleMaxLength,
  readExpiry,
  shortLinkPrefix,
  targetUrlMaxLength,
  toLinkView,
} from '../lib/links.server.ts';
import { logger } from '../lib/logger.server.ts';
import { enforceRateLimit, rateLimitRules } from '../lib/rate-limit.server.ts';
import { requireAuthServices, requireUser } from '../lib/session.server.ts';
import styles from './home.module.css';
import formStyles from './links.module.css';

import type { LinkFormErrors } from '../lib/link-messages.ts';
import type { Route } from './+types/home';

export async function loader({ request, context }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const { searchParams } = new URL(request.url);
  const now = new Date();
  const links = await services.links.list(user);
  return {
    brandName: siteConfig.brand.name,
    username: user.username,
    // The address is shown to its owner only, so they can spot a typo.
    unverifiedEmail: user.emailVerifiedAt === null ? user.email : null,
    verificationSent: searchParams.get('verification') === 'sent',
    deleted: searchParams.get('deleted') === '1',
    links: links.map((link) => toLinkView(link, now)),
    listLimit: linkListLimit,
    aliasPrefix: shortLinkPrefix(),
    limits: { targetUrl: targetUrlMaxLength, alias: aliasMaxLength, title: linkTitleMaxLength },
  };
}

/**
 * Creates a link and continues on its page, which shows the short link next to the long
 * one. Invalid input comes back to this page with the values and one message per field.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const values = {
    targetUrl: formValue(form, 'targetUrl') ?? '',
    alias: formValue(form, 'alias') ?? '',
    title: formValue(form, 'title') ?? '',
  };
  const expiry = readExpiry(form);

  await enforceRateLimit({ request, context }, rateLimitRules.linkCreateAccount, user.id);

  let errors: LinkFormErrors = { expiresAt: 'expiresAt.invalid' };
  if (expiry.ok) {
    try {
      const link = await services.links.create(user, { ...values, expiresAt: expiry.expiresAt });
      logger.info({ userId: user.id, linkId: link.id }, 'Link created');
      return redirect(`/links/${link.id}?created=1`, { status: 303 });
    } catch (error) {
      if (!isValidationError(error)) {
        throw linkErrorResponse(request, error);
      }
      errors = firstLinkErrors(error.fieldErrors);
    }
  }
  return data({ errors, values, expiry: expiry.submitted }, { status: 400 });
}

/**
 * Start page for signed-in users: the form to shorten a link and the user's links, newest
 * first. Search, filters, pages and the app navigation follow with the dashboard (step 13).
 */
export default function Home({ loaderData, actionData }: Route.ComponentProps) {
  const { t, formatNumber } = useTranslator();
  const navigation = useNavigation();
  const busy = navigation.state === 'submitting' && navigation.formAction === '/?index';
  const errors: LinkFormErrors = actionData?.errors ?? {};
  const message = (field: string) => {
    const code = errors[field];
    return code === undefined ? undefined : t(linkErrorMessages[code]);
  };
  // The optional fields stay open when they hold a value or an error.
  const optionsOpen =
    actionData !== undefined &&
    (actionData.values.alias !== '' ||
      actionData.values.title !== '' ||
      actionData.expiry.value !== '' ||
      ['alias', 'title', 'expiresAt'].some((field) => errors[field] !== undefined));
  const { links } = loaderData;

  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      pageTitle={t('home.title')}
    >
      <h1 className={styles.title}>{t('home.title')}</h1>
      {loaderData.deleted ? (
        <p role="status" className={formStyles.status}>
          {t('links.delete.done')}
        </p>
      ) : null}
      {loaderData.unverifiedEmail === null ? (
        <section className={styles.section} aria-labelledby="create-title">
          <h2 id="create-title" className={styles.sectionTitle}>
            {t('links.create.title')}
          </h2>
          {/* The server checks every field and answers in the visitor's language. */}
          <Form method="post" className={formStyles.form} noValidate>
            <CsrfField />
            <TextField
              type="url"
              name="targetUrl"
              label={t('links.fields.targetUrl')}
              hint={t('links.fields.targetUrlHint')}
              inputMode="url"
              autoComplete="url"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={loaderData.limits.targetUrl}
              required
              defaultValue={actionData?.values.targetUrl}
              error={message('targetUrl')}
            />
            <details className={formStyles.options} open={optionsOpen || undefined}>
              <summary className={formStyles.summary}>{t('links.create.moreOptions')}</summary>
              <div className={formStyles.optionFields}>
                <AliasField
                  name="alias"
                  prefix={loaderData.aliasPrefix}
                  label={t('links.fields.alias')}
                  hint={t('links.fields.aliasHint')}
                  maxLength={loaderData.limits.alias}
                  defaultValue={actionData?.values.alias}
                  error={message('alias')}
                />
                <TextField
                  type="text"
                  name="title"
                  label={t('links.fields.title')}
                  hint={t('links.fields.titleHint', { count: loaderData.limits.title })}
                  autoComplete="off"
                  defaultValue={actionData?.values.title}
                  error={message('title')}
                />
                <ExpiryField submitted={actionData?.expiry.value} error={message('expiresAt')} />
              </div>
            </details>
            <Button type="submit" busy={busy} busyLabel={t('links.create.busy')}>
              {t('links.create.submit')}
            </Button>
          </Form>
        </section>
      ) : (
        <VerificationNotice email={loaderData.unverifiedEmail} sent={loaderData.verificationSent} />
      )}
      <section className={styles.section} aria-labelledby="links-title">
        <h2 id="links-title" className={styles.sectionTitle}>
          {t('links.list.title')}
        </h2>
        {links.length === 0 ? (
          <EmptyState title={t('links.list.emptyTitle')}>{t('links.list.emptyBody')}</EmptyState>
        ) : (
          <ul className={styles.list}>
            {links.map((link) => (
              <li key={link.id} className={styles.item} data-state={link.state}>
                <p className={styles.itemHead}>
                  <Link to={`/links/${link.id}`} className={styles.code} translate="no">
                    {link.shortText}
                  </Link>
                  <LinkBadges link={link} />
                </p>
                {link.title === null ? null : <p className={styles.itemTitle}>{link.title}</p>}
                <p className={styles.target} translate="no">
                  {link.targetUrl}
                </p>
                <p className={styles.meta}>
                  {t('links.list.created')} <LocalDateTime value={link.createdAt} />
                  {link.expiresAt === null ? null : (
                    <>
                      {' · '}
                      {t(
                        link.state === 'expired' ? 'links.list.expired' : 'links.list.expires',
                      )}{' '}
                      <LocalDateTime value={link.expiresAt} />
                    </>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
        {links.length >= loaderData.listLimit ? (
          <p className={styles.meta}>
            {t('links.list.limited', { count: formatNumber(loaderData.listLimit) })}
          </p>
        ) : null}
      </section>
    </AppShell>
  );
}
