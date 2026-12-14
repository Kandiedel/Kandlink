import { resolvePreferences } from '@kandlink/i18n';
import { Button, cx, TextField } from '@kandlink/ui';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { isValidationError } from '../lib/accounts.server.ts';
import { signUpErrorMessages } from '../lib/auth-messages.ts';
import { siteConfig } from '../lib/config.server.ts';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { logger } from '../lib/logger.server.ts';
import { enforceRateLimit, rateLimitRules } from '../lib/rate-limit.server.ts';
import { requestError } from '../lib/request-error.server.ts';
import { requireAuthServices, requireUser } from '../lib/session.server.ts';
import styles from './account.module.css';
import formStyles from './links.module.css';

import type { Route } from './+types/account-email';
import type { FieldErrors } from '@kandlink/core';

export async function loader({ request, context }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const pending = await services.emailChange.pending(user);
  const done = new URL(request.url).searchParams.get('done');
  return {
    brandName: siteConfig.brand.name,
    username: user.username,
    // Shown to its owner only.
    email: user.email,
    unconfirmed: user.emailVerifiedAt === null,
    pending: pending === null ? null : { newEmail: pending.newEmail, stage: pending.stage },
    requested: done === 'requested',
    cancelled: done === 'cancelled',
  };
}

type CurrentPasswordError = 'required' | 'incorrect';
type NewEmailError = 'required' | 'invalid' | 'unchanged';

interface EmailErrors {
  readonly current?: CurrentPasswordError;
  readonly newEmail?: NewEmailError;
}

/**
 * Starts a change of the email address (with the current password) or cancels the pending
 * one. The answer never says whether another account uses the new address: that is only
 * told to the owner of that address, by mail.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const intent = formValue(form, 'intent');

  if (intent === 'cancel') {
    await services.emailChange.cancel(user);
    logger.info({ userId: user.id }, 'Email change cancelled');
    return redirect('/account/email?done=cancelled', 303);
  }
  if (intent !== 'request') {
    throw requestError(request, 400);
  }

  const newEmail = formValue(form, 'newEmail') ?? '';
  const currentPassword = formValue(form, 'currentPassword') ?? '';
  const missing: EmailErrors = {
    ...(newEmail.trim() === '' ? { newEmail: 'required' } : {}),
    ...(currentPassword === '' ? { current: 'required' } : {}),
  };
  if (missing.current !== undefined || missing.newEmail !== undefined) {
    return data({ errors: missing, newEmail }, { status: 400 });
  }
  await enforceRateLimit({ request, context }, rateLimitRules.emailChangeAccount, user.id);

  try {
    await services.emailChange.request(user, {
      newEmail,
      currentPassword,
      locale: resolvePreferences(request.headers).locale,
    });
  } catch (error) {
    if (!isValidationError(error)) {
      throw error;
    }
    if (error.fieldErrors.currentPassword !== undefined) {
      logger.info({ userId: user.id }, 'Email change refused: wrong current password');
    }
    return data({ errors: emailErrors(error.fieldErrors), newEmail }, { status: 400 });
  }
  logger.info({ userId: user.id }, 'Email change requested');
  return redirect('/account/email?done=requested', 303);
}

function emailErrors(fieldErrors: FieldErrors): EmailErrors {
  if (fieldErrors.currentPassword !== undefined) {
    return { current: 'incorrect' };
  }
  return { newEmail: fieldErrors.newEmail?.includes('email.unchanged') ? 'unchanged' : 'invalid' };
}

const currentMessages = {
  required: 'account.changeEmail.errors.currentRequired',
  incorrect: 'account.changeEmail.errors.incorrect',
} as const;

const newEmailMessages = {
  required: 'account.changeEmail.errors.newRequired',
  invalid: signUpErrorMessages['email.invalid'],
  unchanged: 'account.changeEmail.errors.unchanged',
} as const;

export default function AccountEmail({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const navigation = useNavigation();
  const busy =
    navigation.state === 'submitting' && navigation.formData?.get('intent') === 'request';
  const errors: EmailErrors = actionData?.errors ?? {};
  const { pending } = loaderData;
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="account"
      pageTitle={t('account.changeEmail.title')}
    >
      <div className={formStyles.page}>
        <Link to="/account" className={cx(formStyles.navLink, 'text-action')}>
          {t('account.back')}
        </Link>
        <h1 className={formStyles.title}>{t('account.changeEmail.title')}</h1>
        {loaderData.cancelled ? (
          <p role="status" className={formStyles.status}>
            {t('account.changeEmail.cancelled')}
          </p>
        ) : null}
        {pending === null ? null : (
          <section
            className={styles.pending}
            aria-labelledby="pending-title"
            role={loaderData.requested ? 'status' : undefined}
          >
            <h2 id="pending-title" className={styles.sectionTitle}>
              {t('account.changeEmail.pendingTitle')}
            </h2>
            <p className={styles.body}>
              {pending.stage === 'confirm_old'
                ? t('account.changeEmail.pendingOld', {
                    email: loaderData.email,
                    newEmail: pending.newEmail,
                  })
                : t('account.changeEmail.pendingNew', { newEmail: pending.newEmail })}
            </p>
            <p className={styles.body}>{t('account.changeEmail.pendingValidity')}</p>
            <Form method="post">
              <CsrfField />
              <input type="hidden" name="intent" value="cancel" />
              <Button type="submit" variant="secondary">
                {t('account.changeEmail.cancel')}
              </Button>
            </Form>
          </section>
        )}
        <p className={formStyles.body}>
          {t(
            loaderData.unconfirmed
              ? 'account.changeEmail.bodyUnconfirmed'
              : 'account.changeEmail.body',
          )}
        </p>
        <Form method="post" className={formStyles.form} noValidate>
          <CsrfField />
          <input type="hidden" name="intent" value="request" />
          {/* Lets password managers relate the password field to the right account. */}
          <input
            type="text"
            name="username"
            value={loaderData.username}
            autoComplete="username"
            readOnly
            hidden
          />
          <TextField
            type="email"
            name="newEmail"
            label={t('account.changeEmail.new')}
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            defaultValue={actionData?.newEmail}
            error={errors.newEmail === undefined ? undefined : t(newEmailMessages[errors.newEmail])}
          />
          <TextField
            type="password"
            name="currentPassword"
            label={t('account.changeEmail.current')}
            autoComplete="current-password"
            required
            error={errors.current === undefined ? undefined : t(currentMessages[errors.current])}
          />
          <Button type="submit" busy={busy} busyLabel={t('account.changeEmail.busy')}>
            {t('account.changeEmail.submit')}
          </Button>
        </Form>
      </div>
    </AppShell>
  );
}
