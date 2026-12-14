import { Button, cx, TextField } from '@kandlink/ui';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { isValidationError } from '../lib/accounts.server.ts';
import { isSignUpErrorCode, signUpErrorMessages } from '../lib/auth-messages.ts';
import { siteConfig } from '../lib/config.server.ts';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { logger } from '../lib/logger.server.ts';
import { enforceRateLimit, rateLimitRules } from '../lib/rate-limit.server.ts';
import { requireAuthServices, requireUser } from '../lib/session.server.ts';
import styles from './links.module.css';

import type { SignUpErrorCode } from '../lib/auth-messages.ts';
import type { Route } from './+types/account-username';

export function loader({ request, context }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  return { brandName: siteConfig.brand.name, username: user.username };
}

type UsernameError = 'required' | SignUpErrorCode;

/**
 * Renames the account. No password: the name only identifies the account at sign-in and
 * gives no access to anything. The old name is free for others right away.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const username = formValue(form, 'username') ?? '';
  if (username.trim() === '') {
    return failed('required', username);
  }
  await enforceRateLimit({ request, context }, rateLimitRules.usernameChangeAccount, user.id);

  try {
    const changed = await services.accounts.changeUsername(user, username);
    if (changed !== user.username) {
      logger.info({ userId: user.id }, 'Username changed');
    }
  } catch (error) {
    if (!isValidationError(error)) {
      throw error;
    }
    return failed(
      error.fieldErrors.username?.find(isSignUpErrorCode) ?? 'username.invalid',
      username,
    );
  }
  return redirect('/account?username=changed', 303);
}

function failed(error: UsernameError, username: string) {
  return data({ error, username }, { status: 400 });
}

export default function AccountUsername({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const busy = useNavigation().state === 'submitting';
  const error = actionData?.error;
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="account"
      pageTitle={t('account.changeUsername.title')}
    >
      <div className={styles.page}>
        <Link to="/account" className={cx(styles.navLink, 'text-action')}>
          {t('account.back')}
        </Link>
        <h1 className={styles.title}>{t('account.changeUsername.title')}</h1>
        <p className={styles.body}>{t('account.changeUsername.body')}</p>
        <Form method="post" className={styles.form} noValidate>
          <CsrfField />
          <TextField
            type="text"
            name="username"
            label={t('account.changeUsername.new')}
            hint={t('auth.fields.usernameHint')}
            defaultValue={actionData?.username ?? loaderData.username}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            error={
              error === undefined
                ? undefined
                : t(
                    error === 'required'
                      ? 'account.changeUsername.required'
                      : signUpErrorMessages[error],
                  )
            }
          />
          <Button type="submit" busy={busy} busyLabel={t('account.changeUsername.busy')}>
            {t('account.changeUsername.submit')}
          </Button>
        </Form>
      </div>
    </AppShell>
  );
}
