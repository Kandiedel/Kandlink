import { resolvePreferences } from '@kandlink/i18n';
import { Button, TextField } from '@kandlink/ui';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AuthPage } from '../components/AuthPage.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import {
  defaultPasswordResetPolicy,
  isSecretToken,
  isValidationError,
  passwordMinLength,
  passwordResetMinutes,
} from '../lib/accounts.server.ts';
import { isSignUpErrorCode, signUpErrorMessages } from '../lib/auth-messages.ts';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { logger } from '../lib/logger.server.ts';
import { expiredSessionCookie, requireAuthServices } from '../lib/session.server.ts';
import styles from './auth-form.module.css';

import type { SignUpErrorCode } from '../lib/auth-messages.ts';
import type { Route } from './+types/reset-password';
import type { FieldErrors } from '@kandlink/core';

/**
 * Like the confirmation link, opening the link from the mail changes nothing: it only looks
 * the token up, so a link that is malformed, used, replaced or expired is reported right
 * away. The token is used, and checked again, when the visitor submits a new password.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const token = new URL(request.url).searchParams.get('token') ?? '';
  const open =
    isSecretToken(token) &&
    (await requireAuthServices(request, context).passwordReset.isOpen(token));
  return {
    token: open ? token : null,
    minutes: passwordResetMinutes(defaultPasswordResetPolicy),
    passwordMinLength,
  };
}

/**
 * Sets the new password. Every session of the account ends, including the visitor's own if
 * there is one, and the visitor signs in again with the new password: a link from a mail
 * alone never signs anybody in.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const token = formValue(form, 'token') ?? '';
  try {
    const result = await services.passwordReset.reset({
      token,
      password: formValue(form, 'password') ?? '',
      locale: resolvePreferences(request.headers).locale,
    });
    if (!result.reset) {
      return data({ error: undefined, token: null }, { status: 400 });
    }
    logger.info({ userId: result.userId }, 'Password reset; all sessions ended');
  } catch (error) {
    if (!isValidationError(error)) {
      throw error;
    }
    // The token goes back with the answer: the page that renders it has no token in its
    // address, and the link still works.
    return data({ error: passwordError(error.fieldErrors), token }, { status: 400 });
  }
  return redirect('/login?reset=done', {
    status: 303,
    headers: { 'Set-Cookie': expiredSessionCookie() },
  });
}

function passwordError(fieldErrors: FieldErrors): SignUpErrorCode | undefined {
  return fieldErrors.password?.find(isSignUpErrorCode);
}

export default function ResetPassword({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const busy = useNavigation().state === 'submitting';
  // After a submission, the answer decides: the link failed, or it still works.
  const token = actionData === undefined ? loaderData.token : actionData.token;

  if (token === null) {
    return (
      <AuthPage title={t('auth.resetPassword.invalidTitle')}>
        <p role={actionData === undefined ? undefined : 'alert'}>
          {t('auth.resetPassword.invalidBody', { count: loaderData.minutes })}
        </p>
        <p>
          <Link to="/forgot-password">{t('auth.resetPassword.requestLink')}</Link>
        </p>
      </AuthPage>
    );
  }
  const error = actionData?.error;
  return (
    <AuthPage title={t('auth.resetPassword.title')}>
      <p>{t('auth.resetPassword.body')}</p>
      {/* The token goes in the body; the address of the form carries none. */}
      <Form method="post" action="/reset-password" className={styles.form} noValidate>
        <CsrfField />
        <input type="hidden" name="token" value={token} />
        <TextField
          type="password"
          name="password"
          label={t('auth.resetPassword.newPassword')}
          hint={t('auth.fields.newPasswordHint')}
          autoComplete="new-password"
          minLength={loaderData.passwordMinLength}
          required
          error={error === undefined ? undefined : t(signUpErrorMessages[error])}
        />
        <Button type="submit" busy={busy} busyLabel={t('auth.resetPassword.busy')}>
          {t('auth.resetPassword.submit')}
        </Button>
      </Form>
    </AuthPage>
  );
}
