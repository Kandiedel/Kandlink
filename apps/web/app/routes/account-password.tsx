import { resolvePreferences } from '@kandlink/i18n';
import { Button, cx, TextField } from '@kandlink/ui';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { isValidationError, passwordMinLength } from '../lib/accounts.server.ts';
import { isSignUpErrorCode, signUpErrorMessages } from '../lib/auth-messages.ts';
import { siteConfig } from '../lib/config.server.ts';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { logger } from '../lib/logger.server.ts';
import { enforceRateLimit, rateLimitRules } from '../lib/rate-limit.server.ts';
import { requireAuthServices, requireUser, serializeSessionCookie } from '../lib/session.server.ts';
import { userAgentLabel } from '../lib/user-agent.server.ts';
import styles from './links.module.css';

import type { SignUpErrorCode } from '../lib/auth-messages.ts';
import type { Route } from './+types/account-password';
import type { FieldErrors } from '@kandlink/core';

export function loader({ request, context }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  return { brandName: siteConfig.brand.name, username: user.username, passwordMinLength };
}

/** What went wrong with the current password: missing, or not the right one. */
type CurrentPasswordError = 'required' | 'incorrect';
/** What went wrong with the new password: missing, or against the rules of sign-up. */
type NewPasswordError = 'required' | SignUpErrorCode;

interface PasswordErrors {
  readonly current?: CurrentPasswordError;
  readonly new?: NewPasswordError;
}

/**
 * Changes the password after checking the current one. Every session of the account ends,
 * this one included, and the visitor gets a fresh session right away: whoever knew the old
 * password or held an old session cookie is out, the person who changed it stays in.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const currentPassword = formValue(form, 'currentPassword') ?? '';
  const newPassword = formValue(form, 'newPassword') ?? '';

  const missing: PasswordErrors = {
    ...(currentPassword === '' ? { current: 'required' } : {}),
    ...(newPassword === '' ? { new: 'required' } : {}),
  };
  if (missing.current !== undefined || missing.new !== undefined) {
    return data({ errors: missing }, { status: 400 });
  }
  await enforceRateLimit({ request, context }, rateLimitRules.passwordChangeAccount, user.id);

  try {
    await services.accounts.changePassword(user, {
      currentPassword,
      newPassword,
      locale: resolvePreferences(request.headers).locale,
    });
  } catch (error) {
    if (!isValidationError(error)) {
      throw error;
    }
    if (error.fieldErrors.currentPassword !== undefined) {
      logger.info({ userId: user.id }, 'Password change refused: wrong current password');
    }
    return data({ errors: passwordErrors(error.fieldErrors) }, { status: 400 });
  }

  const session = await services.sessions.start(user.id, {
    userAgentLabel: userAgentLabel(request.headers.get('user-agent')),
  });
  logger.info({ userId: user.id }, 'Password changed; all other sessions ended');
  return redirect('/account?password=changed', {
    status: 303,
    headers: { 'Set-Cookie': serializeSessionCookie(session.token, session.expiresAt) },
  });
}

function passwordErrors(fieldErrors: FieldErrors): PasswordErrors {
  if (fieldErrors.currentPassword !== undefined) {
    return { current: 'incorrect' };
  }
  const code = fieldErrors.newPassword?.find(isSignUpErrorCode);
  return code === undefined ? {} : { new: code };
}

const currentMessages = {
  required: 'account.password.errors.currentRequired',
  incorrect: 'account.password.errors.incorrect',
} as const;

export default function AccountPassword({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const busy = useNavigation().state === 'submitting';
  const errors: PasswordErrors = actionData?.errors ?? {};
  const newError = errors.new;
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="account"
      pageTitle={t('account.password.title')}
    >
      <div className={styles.page}>
        <Link to="/account" className={cx(styles.navLink, 'text-action')}>
          {t('account.back')}
        </Link>
        <h1 className={styles.title}>{t('account.password.title')}</h1>
        <p className={styles.body}>{t('account.password.body')}</p>
        <Form method="post" className={styles.form} noValidate>
          <CsrfField />
          {/* Lets password managers save the new password for the right account. */}
          <input
            type="text"
            name="username"
            value={loaderData.username}
            autoComplete="username"
            readOnly
            hidden
          />
          <TextField
            type="password"
            name="currentPassword"
            label={t('account.password.current')}
            autoComplete="current-password"
            required
            error={errors.current === undefined ? undefined : t(currentMessages[errors.current])}
          />
          <TextField
            type="password"
            name="newPassword"
            label={t('account.password.new')}
            hint={t('auth.fields.newPasswordHint')}
            autoComplete="new-password"
            minLength={loaderData.passwordMinLength}
            required
            error={
              newError === undefined
                ? undefined
                : t(
                    newError === 'required'
                      ? 'account.password.errors.newRequired'
                      : signUpErrorMessages[newError],
                  )
            }
          />
          <Button type="submit" busy={busy} busyLabel={t('account.password.busy')}>
            {t('account.password.submit')}
          </Button>
        </Form>
      </div>
    </AppShell>
  );
}
