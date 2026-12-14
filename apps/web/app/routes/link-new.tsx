import { AliasField, Button, TextField } from '@kandlink/ui';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { ExpiryField } from '../components/links/ExpiryField.tsx';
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
  linkTitleMaxLength,
  readExpiry,
  shortLinkPrefix,
  targetUrlMaxLength,
} from '../lib/links.server.ts';
import { logger } from '../lib/logger.server.ts';
import { enforceRateLimit, rateLimitRules } from '../lib/rate-limit.server.ts';
import { requireAuthServices, requireUser } from '../lib/session.server.ts';
import formStyles from './links.module.css';

import type { LinkFormErrors } from '../lib/link-messages.ts';
import type { Route } from './+types/link-new';

export function loader({ request, context }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  const { searchParams } = new URL(request.url);
  return {
    brandName: siteConfig.brand.name,
    username: user.username,
    // The address is shown to its owner only, so they can spot a typo.
    unverifiedEmail: user.emailVerifiedAt === null ? user.email : null,
    verificationSent: searchParams.get('verification') === 'sent',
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
 * The form to shorten a link. The long URL is all it takes; alias, title and expiry are
 * behind a disclosure. Accounts without a confirmed address see how to confirm it instead.
 */
export default function NewLink({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const navigation = useNavigation();
  const busy = navigation.state === 'submitting' && navigation.formAction === '/links/new';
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

  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="links"
      pageTitle={t('links.new.title')}
    >
      <div className={formStyles.page}>
        <Link to="/" className={formStyles.navLink}>
          {t('links.page.back')}
        </Link>
        <h1 className={formStyles.title}>{t('links.create.title')}</h1>
        {/* The server checks every field and answers in the visitor's language. */}
        {loaderData.unverifiedEmail === null ? (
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
        ) : (
          <VerificationNotice
            email={loaderData.unverifiedEmail}
            sent={loaderData.verificationSent}
          />
        )}
      </div>
    </AppShell>
  );
}
