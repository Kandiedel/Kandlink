import { Button, cx } from '@kandlink/ui';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import {
  activeAskedField,
  activeField,
  CreateLinkFields,
} from '../components/links/LinkFormFields.tsx';
import { VerificationNotice } from '../components/VerificationNotice.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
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
    // The start page of the website sends the long URL along; the form only fills it in.
    initialTargetUrl: prefilledTargetUrl(searchParams.get('url')),
    aliasPrefix: shortLinkPrefix(),
    limits: { targetUrl: targetUrlMaxLength, alias: aliasMaxLength, title: linkTitleMaxLength },
  };
}

/**
 * A URL handed over in `?url=`, trimmed; `undefined` for none. It is only a default for the
 * field and is checked like any input when the form is sent. A value longer than any valid
 * target is dropped instead of cut, so the field never shows a different address.
 */
function prefilledTargetUrl(value: string | null): string | undefined {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' || trimmed.length > targetUrlMaxLength ? undefined : trimmed;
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
  // A form that does not ask (an older client) creates an active link, like before.
  const active = !form.has(activeAskedField) || form.has(activeField);

  await enforceRateLimit({ request, context }, rateLimitRules.linkCreateAccount, user.id);

  let errors: LinkFormErrors = { expiresAt: 'expiresAt.invalid' };
  if (expiry.ok) {
    try {
      const link = await services.links.create(user, {
        ...values,
        expiresAt: expiry.expiresAt,
        status: active ? 'active' : 'disabled',
      });
      logger.info({ userId: user.id, linkId: link.id }, 'Link created');
      return redirect(`/links/${link.id}?created=1`, { status: 303 });
    } catch (error) {
      if (!isValidationError(error)) {
        throw linkErrorResponse(request, error);
      }
      errors = firstLinkErrors(error.fieldErrors);
    }
  }
  return data({ errors, values: { ...values, active }, expiry: expiry.submitted }, { status: 400 });
}

/**
 * The form to shorten a link. The long URL is all it takes; alias, title and expiry are
 * behind a disclosure. Accounts without a confirmed address see how to confirm it instead.
 * The dashboard opens the same form in a dialog; this page is its fallback without
 * JavaScript and the target of direct links.
 */
export default function NewLink({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const navigation = useNavigation();
  const busy = navigation.state === 'submitting' && navigation.formAction === '/links/new';

  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="links"
      pageTitle={t('links.new.title')}
    >
      <div className={formStyles.page}>
        <Link to="/" className={cx(formStyles.navLink, 'text-action')}>
          {t('links.page.back')}
        </Link>
        <h1 className={formStyles.title}>{t('links.create.title')}</h1>
        {/* The server checks every field and answers in the visitor's language. */}
        {loaderData.unverifiedEmail === null ? (
          <Form method="post" className={formStyles.form} noValidate>
            <CreateLinkFields
              aliasPrefix={loaderData.aliasPrefix}
              limits={loaderData.limits}
              result={actionData}
              initialTargetUrl={loaderData.initialTargetUrl}
            />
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
