import { resolvePreferences } from '@kandlink/i18n';
import { Button, TextField } from '@kandlink/ui';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AuthPage } from '../components/AuthPage.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { checkEmail } from '../lib/accounts.server.ts';
import { clientAddressContext } from '../lib/client-address.ts';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { logger } from '../lib/logger.server.ts';
import { clientSubject, enforceRateLimit, rateLimitRules } from '../lib/rate-limit.server.ts';
import { redirectSignedIn, requireAuthServices } from '../lib/session.server.ts';
import styles from './auth-form.module.css';

import type { Route } from './+types/forgot-password';
import type { AppMessageKey } from '@kandlink/i18n';

type EmailProblem = 'required' | 'invalid';

const emailMessages = {
  required: 'auth.errors.email.required',
  invalid: 'auth.errors.email.invalid',
} as const satisfies Record<EmailProblem, AppMessageKey>;

export function loader({ context }: Route.LoaderArgs) {
  redirectSignedIn(context);
  return null;
}

/**
 * Sends a reset link if the address belongs to an account. Known and unknown addresses
 * lead to the same page after the same work (one lookup), so the form cannot be used to
 * find out who has an account. Only a missing or malformed address is reported; that says
 * nothing about any account.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const email = (formValue(form, 'email') ?? '').trim();

  const problem = emailProblem(email);
  if (problem !== undefined) {
    return data({ problem, email }, { status: 400 });
  }
  await enforceRateLimit(
    { request, context },
    rateLimitRules.passwordResetAddress,
    clientSubject(context),
  );
  await services.passwordReset.request(email, resolvePreferences(request.headers).locale);
  // Never the address, and not whether it has an account.
  logger.info({ ip: context.get(clientAddressContext) }, 'Password reset requested');
  return redirect('/forgot-password/sent', { status: 303 });
}

function emailProblem(email: string): EmailProblem | undefined {
  if (email === '') {
    return 'required';
  }
  return checkEmail(email) === undefined ? undefined : 'invalid';
}

export default function ForgotPassword({ actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const busy = useNavigation().state === 'submitting';
  return (
    <AuthPage
      title={t('auth.forgotPassword.title')}
      footer={
        <>
          {t('auth.forgotPassword.remembered')}{' '}
          <Link to="/login">{t('auth.forgotPassword.signInLink')}</Link>
        </>
      }
    >
      <p>{t('auth.forgotPassword.body')}</p>
      {/* The server checks the field and answers in the visitor's language. */}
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
          defaultValue={actionData?.email}
          error={actionData === undefined ? undefined : t(emailMessages[actionData.problem])}
        />
        <Button type="submit" busy={busy} busyLabel={t('auth.forgotPassword.busy')}>
          {t('auth.forgotPassword.submit')}
        </Button>
      </Form>
    </AuthPage>
  );
}
