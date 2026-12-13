import { resolvePreferences } from '@kandlink/i18n';
import { Button, TextField } from '@kandlink/ui';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AuthPage } from '../components/AuthPage.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { isValidationError, passwordMinLength } from '../lib/accounts.server.ts';
import { isSignUpErrorCode, signUpErrorMessages } from '../lib/auth-messages.ts';
import { formValue } from '../lib/forms.server.ts';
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
          {t('auth.signUp.haveAccount')} <Link to="/login">{t('auth.signUp.signInLink')}</Link>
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
          hint={t('auth.fields.newPasswordHint')}
          autoComplete="new-password"
          minLength={loaderData.passwordMinLength}
          required
          error={message('password')}
        />
        <Button type="submit" busy={busy} busyLabel={t('auth.signUp.busy')}>
          {t('auth.signUp.submit')}
        </Button>
      </Form>
    </AuthPage>
  );
}
