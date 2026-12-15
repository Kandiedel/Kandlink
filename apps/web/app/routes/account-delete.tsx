import { resolvePreferences } from '@kandlink/i18n';
import { Button, cx, TextField } from '@kandlink/ui';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { isValidationError } from '../lib/accounts.server.ts';
import { siteConfig } from '../lib/config.server.ts';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { logger } from '../lib/logger.server.ts';
import { enforceRateLimit, rateLimitRules } from '../lib/rate-limit.server.ts';
import { expiredSessionCookie, requireAuthServices, requireUser } from '../lib/session.server.ts';
import styles from './links.module.css';

import type { Route } from './+types/account-delete';
import type { FieldErrors } from '@kandlink/core';

export function loader({ request, context }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  return { brandName: siteConfig.brand.name, username: user.username };
}

interface DeleteErrors {
  readonly username?: 'required' | 'mismatch';
  readonly password?: 'required' | 'incorrect';
}

/**
 * Deletes the account for good once the password and the typed username match. Every
 * session of the account is gone with it, so the visitor's cookie is removed and the sign-in
 * page says what happened. A notice goes to the address the account had.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const username = formValue(form, 'confirmUsername') ?? '';
  const password = formValue(form, 'password') ?? '';

  const missing: DeleteErrors = {
    ...(username.trim() === '' ? { username: 'required' } : {}),
    ...(password === '' ? { password: 'required' } : {}),
  };
  if (missing.username !== undefined || missing.password !== undefined) {
    return data({ errors: missing }, { status: 400 });
  }
  await enforceRateLimit({ request, context }, rateLimitRules.accountDeleteAccount, user.id);

  try {
    await services.accountData.delete(user, {
      password,
      username,
      locale: resolvePreferences(request.headers).locale,
    });
  } catch (error) {
    if (!isValidationError(error)) {
      throw error;
    }
    if (error.fieldErrors.password !== undefined) {
      logger.info({ userId: user.id }, 'Account deletion refused: wrong password');
    }
    return data({ errors: deleteErrors(error.fieldErrors) }, { status: 400 });
  }

  logger.info({ userId: user.id }, 'Account deleted');
  return redirect('/login?account=deleted', {
    status: 303,
    headers: { 'Set-Cookie': expiredSessionCookie() },
  });
}

function deleteErrors(fieldErrors: FieldErrors): DeleteErrors {
  return {
    ...(fieldErrors.username === undefined ? {} : { username: 'mismatch' }),
    ...(fieldErrors.password === undefined ? {} : { password: 'incorrect' }),
  };
}

const usernameMessages = {
  required: 'account.delete.errors.usernameRequired',
  mismatch: 'account.delete.errors.usernameMismatch',
} as const;

const passwordMessages = {
  required: 'account.delete.errors.passwordRequired',
  incorrect: 'account.delete.errors.incorrect',
} as const;

export default function AccountDelete({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const busy = useNavigation().state === 'submitting';
  const errors: DeleteErrors = actionData?.errors ?? {};
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="account"
      pageTitle={t('account.delete.title')}
    >
      <div className={styles.page}>
        <Link to="/account" className={cx(styles.navLink, 'text-action')}>
          {t('account.back')}
        </Link>
        <h1 className={styles.title}>{t('account.delete.title')}</h1>
        <p className={styles.body}>{t('account.delete.body')}</p>
        <Link to="/account#data" className={cx(styles.navLink, 'text-action')}>
          {t('account.delete.exportLink')}
        </Link>
        <Form method="post" className={styles.form} noValidate>
          <CsrfField />
          <TextField
            type="text"
            name="confirmUsername"
            label={t('account.delete.username')}
            hint={t('account.delete.usernameHint', { username: loaderData.username })}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            error={errors.username === undefined ? undefined : t(usernameMessages[errors.username])}
          />
          <TextField
            type="password"
            name="password"
            label={t('account.delete.password')}
            autoComplete="current-password"
            required
            error={errors.password === undefined ? undefined : t(passwordMessages[errors.password])}
          />
          <Button
            type="submit"
            variant="destructive"
            busy={busy}
            busyLabel={t('account.delete.busy')}
          >
            {t('account.delete.submit')}
          </Button>
        </Form>
      </div>
    </AppShell>
  );
}
