import { resolvePreferences } from '@kandlink/i18n';
import { Button, TextField } from '@kandlink/ui';
import { useState } from 'react';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AuthPage } from '../components/AuthPage.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { isValidationError, passwordMinLength } from '../lib/accounts.server.ts';
import { isSignUpErrorCode, signUpErrorMessages } from '../lib/auth-messages.ts';
import { formValue } from '../lib/forms.server.ts';
import { useHydrated } from '../lib/hydrated.ts';
import { useTranslator } from '../lib/i18n.ts';
import { logger } from '../lib/logger.server.ts';
import { clientSubject, enforceRateLimit, rateLimitRules } from '../lib/rate-limit.server.ts';
import { redirectSignedIn, requireAuthServices } from '../lib/session.server.ts';
import styles from './auth-form.module.css';

import type { SignUpErrorCode } from '../lib/auth-messages.ts';
import type { Route } from './+types/signup';
import type { FieldErrors } from '@kandlink/core';

const fields = ['email', 'username', 'password'] as const;
type SignUpField = (typeof fields)[number];
type SignUpErrors = Partial<Record<SignUpField, SignUpErrorCode>>;

export function loader({ context }: Route.LoaderArgs) {
  redirectSignedIn(context);
  // From the server: the account rules are server-only code.
  return { passwordMinLength };
}

/**
 * Creates an account. A new and a taken email address lead to the same page, so the form
 * cannot be used to find out who has an account; only a taken username is reported.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const input = {
    email: formValue(form, 'email') ?? '',
    username: formValue(form, 'username') ?? '',
    password: formValue(form, 'password') ?? '',
    // The language of the page the form was sent from; a taken address gets its notice in it.
    locale: resolvePreferences(request.headers).locale,
  };

  await enforceRateLimit(
    { request, context },
    rateLimitRules.signUpAddress,
    clientSubject(context),
  );

  try {
    const result = await services.accounts.signUp(input);
    if (result.outcome === 'created') {
      logger.info({ userId: result.user.id }, 'Account created');
    } else {
      // Never the address itself. Its owner gets a notice by mail instead.
      logger.info('Sign-up with an address that already has an account');
    }
  } catch (error) {
    if (!isValidationError(error)) {
      throw error;
    }
    return data(
      {
        errors: firstErrors(error.fieldErrors),
        values: { email: input.email, username: input.username },
      },
      { status: 400 },
    );
  }
  return redirect('/signup/done', { status: 303 });
}

/** One message per field is enough; the codes are checked against the known ones. */
function firstErrors(fieldErrors: FieldErrors): SignUpErrors {
  const errors: SignUpErrors = {};
  for (const field of fields) {
    const code = fieldErrors[field]?.find(isSignUpErrorCode);
    if (code !== undefined) {
      errors[field] = code;
    }
  }
  return errors;
}

export default function SignUp({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const busy = useNavigation().state === 'submitting';
  const hydrated = useHydrated();
  const [passwordLength, setPasswordLength] = useState(0);
  const errors: SignUpErrors = actionData?.errors ?? {};
  const message = (field: SignUpField) => {
    const code = errors[field];
    return code === undefined ? undefined : t(signUpErrorMessages[code]);
  };
  return (
    <AuthPage
      title={t('auth.signUp.title')}
      footer={
        <>
          <p data-note>{t('auth.signUp.note')}</p>
          <p>
            {t('auth.signUp.haveAccount')} <Link to="/login">{t('auth.signUp.signInLink')}</Link>
          </p>
        </>
      }
    >
      {/* The server checks every field and answers in the visitor's language. */}
      <Form method="post" className={styles.form} noValidate>
        <CsrfField />
        <TextField
          type="email"
          name="email"
          label={t('auth.fields.email')}
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          required
          defaultValue={actionData?.values.email}
          error={message('email')}
        />
        <TextField
          type="text"
          name="username"
          label={t('auth.fields.username')}
          hint={t('auth.fields.usernameHint')}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          defaultValue={actionData?.values.username}
          error={message('username')}
        />
        <TextField
          type="password"
          name="password"
          label={t('auth.fields.password')}
          // Once the length counter below runs, it shows the minimum instead of the hint.
          hint={hydrated ? undefined : t('auth.fields.newPasswordHint')}
          autoComplete="new-password"
          minLength={loaderData.passwordMinLength}
          required
          error={message('password')}
          onChange={(event) => {
            setPasswordLength(event.currentTarget.value.length);
          }}
        />
        {/* Counts while typing, so it needs JavaScript; without it the hint stays. React sets
            the width through the CSSOM, which the strict style-src allows. */}
        {hydrated ? (
          <PasswordLength length={passwordLength} min={loaderData.passwordMinLength} />
        ) : null}
        <Button type="submit" busy={busy} busyLabel={t('auth.signUp.busy')}>
          {t('auth.signUp.submit')}
        </Button>
      </Form>
    </AuthPage>
  );
}

/** The bar and "10 / 12" under the new password; full once the minimum is reached. */
function PasswordLength({ length, min }: { readonly length: number; readonly min: number }) {
  const { t } = useTranslator();
  const shown = Math.min(length, min);
  return (
    <div className={styles.length}>
      <div
        className={styles.lengthBar}
        role="meter"
        aria-valuemin={0}
        aria-valuemax={min}
        aria-valuenow={shown}
        aria-valuetext={t('auth.signUp.passwordLengthLabel', { length, min })}
        aria-label={t('auth.signUp.passwordLengthName')}
      >
        <div
          className={styles.lengthFill}
          style={{ width: `${String((shown / min) * 100)}%` }}
          data-enough={length >= min || undefined}
        />
      </div>
      <span aria-hidden="true">{t('auth.signUp.passwordLength', { length, min })}</span>
    </div>
  );
}
