import { Button, TextField } from '@kandlink/ui';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AuthPage } from '../components/AuthPage.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { parseLoginIdentifier } from '../lib/accounts.server.ts';
import { clientAddressContext } from '../lib/client-address.ts';
import { formValue, safeReturnPath } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { logger } from '../lib/logger.server.ts';
import { clientSubject, enforceRateLimit, rateLimitRules } from '../lib/rate-limit.server.ts';
import {
  presentedSessionToken,
  redirectSignedIn,
  requireAuthServices,
  serializeSessionCookie,
} from '../lib/session.server.ts';
import { userAgentLabel } from '../lib/user-agent.server.ts';
import styles from './auth-form.module.css';

import type { Route } from './+types/login';
import type { AppMessageKey } from '@kandlink/i18n';

type LoginField = 'identifier' | 'password';

const requiredMessages = {
  identifier: 'auth.errors.identifier.required',
  password: 'auth.errors.password.required',
} as const satisfies Record<LoginField, AppMessageKey>;

export function loader({ request, context }: Route.LoaderArgs) {
  redirectSignedIn(context);
  const { searchParams } = new URL(request.url);
  return {
    redirectTo: safeReturnPath(searchParams.get('redirectTo') ?? undefined),
    // Set by the password reset, which ends every session and sends the visitor here.
    passwordChanged: searchParams.get('reset') === 'done',
    // Set by the account deletion, which removes the session and sends the visitor here.
    accountDeleted: searchParams.get('account') === 'deleted',
  };
}

/**
 * Signs in with email address or username. Every failure gets the same answer, whether the
 * account exists or not (see `AccountService.signIn`). A successful sign-in replaces the
 * visitor's previous session cookie with a new session (no fixation).
 */
export async function action({ request, context }: Route.ActionArgs) {
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const identifier = formValue(form, 'identifier') ?? '';
  const password = formValue(form, 'password') ?? '';

  await enforceRateLimit(
    { request, context },
    rateLimitRules.signInAddress,
    clientSubject(context),
  );
  // Empty fields say so next to the field; they reveal nothing about any account.
  const missing = missingFields(identifier, password);
  if (missing.length > 0) {
    return data({ failed: false, missing, identifier }, { status: 400 });
  }
  const account = accountSubject(identifier);
  if (account !== undefined) {
    await enforceRateLimit({ request, context }, rateLimitRules.signInAccount, account);
  }

  const result = await services.accounts.signIn({ identifier, password });
  if (!result.ok) {
    // Never the identifier: it may be an email address.
    logger.info({ ip: context.get(clientAddressContext) }, 'Sign-in failed');
    return data({ failed: true, missing: [], identifier }, { status: 400 });
  }

  const session = await services.sessions.start(result.user.id, {
    replaces: presentedSessionToken(context) ?? undefined,
    userAgentLabel: userAgentLabel(request.headers.get('user-agent')),
  });
  logger.info({ userId: result.user.id }, 'Signed in');
  return redirect(safeReturnPath(formValue(form, 'redirectTo')), {
    status: 303,
    headers: { 'Set-Cookie': serializeSessionCookie(session.token, session.expiresAt) },
  });
}

function missingFields(identifier: string, password: string): LoginField[] {
  const missing: LoginField[] = [];
  if (identifier.trim() === '') {
    missing.push('identifier');
  }
  if (password === '') {
    missing.push('password');
  }
  return missing;
}

/** The account limit counts attempts per entered account, however it is spelled. */
function accountSubject(identifier: string): string | undefined {
  if (identifier.trim() === '') {
    return undefined;
  }
  const parsed = parseLoginIdentifier(identifier);
  return 'email' in parsed ? parsed.email.toLowerCase() : parsed.username;
}

export default function Login({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const busy = useNavigation().state === 'submitting';
  const missing: readonly LoginField[] = actionData?.missing ?? [];
  const message = (field: LoginField) =>
    missing.includes(field) ? t(requiredMessages[field]) : undefined;
  return (
    <AuthPage
      title={t('auth.signIn.title')}
      footer={
        <>
          {t('auth.signIn.noAccount')} <Link to="/signup">{t('auth.signIn.signUpLink')}</Link>
        </>
      }
    >
      {(loaderData.passwordChanged || loaderData.accountDeleted) && actionData === undefined ? (
        <p role="status" className={styles.status}>
          {t(
            loaderData.passwordChanged
              ? 'auth.signIn.passwordChanged'
              : 'auth.signIn.accountDeleted',
          )}
        </p>
      ) : null}
      {actionData?.failed === true ? (
        <p role="alert" className={styles.alert}>
          {t('auth.signIn.failed')}
        </p>
      ) : null}
      {/* The server checks every field and answers in the visitor's language. */}
      <Form method="post" className={styles.form} noValidate>
        <CsrfField />
        <input type="hidden" name="redirectTo" value={loaderData.redirectTo} />
        <TextField
          type="text"
          name="identifier"
          label={t('auth.fields.identifier')}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          defaultValue={actionData?.identifier}
          error={message('identifier')}
        />
        <div className={styles.labelled}>
          <TextField
            type="password"
            name="password"
            label={t('auth.fields.password')}
            autoComplete="current-password"
            required
            error={message('password')}
          />
          <Link
            to="/forgot-password"
            className={styles.labelAction}
            aria-label={t('auth.signIn.forgotPasswordLink')}
          >
            {t('auth.signIn.forgotPasswordShort')}
          </Link>
        </div>
        <Button type="submit" busy={busy} busyLabel={t('auth.signIn.busy')}>
          {t('auth.signIn.submit')}
        </Button>
      </Form>
    </AuthPage>
  );
}
