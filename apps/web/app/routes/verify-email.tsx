import { Button } from '@kandlink/ui';
import { data, Form, Link, useNavigation } from 'react-router';

import { AuthPage } from '../components/AuthPage.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { isSecretToken } from '../lib/accounts.server.ts';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { logger } from '../lib/logger.server.ts';
import { currentUser, requireAuthServices } from '../lib/session.server.ts';
import styles from './auth-form.module.css';

import type { Route } from './+types/verify-email';

/**
 * Opening the link from the mail only shows a button: mail scanners and link previews
 * follow links, and must not use up the token. Opening it only looks the token up, so a
 * link that is malformed, used, replaced or expired is reported right away; the token is
 * used, and checked again, when the visitor submits the form.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const token = new URL(request.url).searchParams.get('token') ?? '';
  const signedIn = currentUser(context) !== null;
  const open =
    isSecretToken(token) &&
    (await requireAuthServices(request, context).emailVerification.isOpen(token));
  // No 400 here: the loader also runs after a successful submission, when the token has
  // just been used, and its status would replace the 200 of the action.
  return { token: open ? token : null, signedIn };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const result = await services.emailVerification.verify(formValue(form, 'token') ?? '');
  if (!result.verified) {
    return data({ verified: false }, { status: 400 });
  }
  logger.info({ userId: result.userId }, 'Email address confirmed');
  return { verified: true };
}

export default function VerifyEmail({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const busy = useNavigation().state === 'submitting';
  const next = loaderData.signedIn ? (
    <Link to="/">{t('auth.verifyEmail.continueLink')}</Link>
  ) : (
    <Link to="/login">{t('auth.verifyEmail.signInLink')}</Link>
  );

  if (actionData?.verified === true) {
    return (
      <AuthPage title={t('auth.verifyEmail.doneTitle')}>
        <p role="status">{t('auth.verifyEmail.doneBody')}</p>
        <p>{next}</p>
      </AuthPage>
    );
  }
  if (loaderData.token === null || actionData?.verified === false) {
    return (
      <AuthPage title={t('auth.verifyEmail.invalidTitle')}>
        <p role={actionData === undefined ? undefined : 'alert'}>
          {t('auth.verifyEmail.invalidBody')}
        </p>
        <p>{next}</p>
      </AuthPage>
    );
  }
  return (
    <AuthPage title={t('auth.verifyEmail.title')}>
      <p>{t('auth.verifyEmail.body')}</p>
      {/* The token goes in the body; the address of the form carries none. */}
      <Form method="post" action="/verify-email" className={styles.form}>
        <CsrfField />
        <input type="hidden" name="token" value={loaderData.token} />
        <Button type="submit" busy={busy} busyLabel={t('auth.verifyEmail.busy')}>
          {t('auth.verifyEmail.submit')}
        </Button>
      </Form>
    </AuthPage>
  );
}
