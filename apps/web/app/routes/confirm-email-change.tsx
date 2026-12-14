import { resolvePreferences } from '@kandlink/i18n';
import { Button } from '@kandlink/ui';
import { data, Form, Link, useNavigation } from 'react-router';

import { AuthPage } from '../components/AuthPage.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { logger } from '../lib/logger.server.ts';
import { currentUser, requireAuthServices } from '../lib/session.server.ts';
import styles from './auth-form.module.css';

import type { Route } from './+types/confirm-email-change';

/**
 * The links of both email change mails. Like the confirmation link, opening one only shows
 * a button (mail scanners follow links) and looks the token up read-only; the form uses
 * it. No sign-in needed: the link itself proves access to the inbox.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const token = new URL(request.url).searchParams.get('token') ?? '';
  const stage = await requireAuthServices(request, context).emailChange.openStage(token);
  // No 400 here: the loader also runs after a successful submission, when the token has
  // just been used, and its status would replace the 200 of the action.
  return {
    token: stage === null ? null : token,
    stage,
    signedIn: currentUser(context) !== null,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const result = await services.emailChange.confirm(
    formValue(form, 'token') ?? '',
    resolvePreferences(request.headers).locale,
  );
  if (result.outcome === 'failed') {
    return data({ outcome: result.outcome }, { status: 400 });
  }
  logger.info(
    { userId: result.userId },
    result.outcome === 'changed'
      ? 'Email address changed'
      : 'Email change confirmed by the current address',
  );
  return { outcome: result.outcome };
}

export default function ConfirmEmailChange({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const busy = useNavigation().state === 'submitting';
  const next = loaderData.signedIn ? (
    <Link to="/account">{t('account.confirmEmailChange.accountLink')}</Link>
  ) : (
    <Link to="/login">{t('account.confirmEmailChange.signInLink')}</Link>
  );

  if (actionData?.outcome === 'confirmedOld') {
    return (
      <AuthPage title={t('account.confirmEmailChange.oldDoneTitle')}>
        <p role="status">{t('account.confirmEmailChange.oldDoneBody')}</p>
        <p>{next}</p>
      </AuthPage>
    );
  }
  if (actionData?.outcome === 'changed') {
    return (
      <AuthPage title={t('account.confirmEmailChange.newDoneTitle')}>
        <p role="status">{t('account.confirmEmailChange.newDoneBody')}</p>
        <p>{next}</p>
      </AuthPage>
    );
  }
  if (loaderData.token === null || actionData?.outcome === 'failed') {
    return (
      <AuthPage title={t('account.confirmEmailChange.invalidTitle')}>
        <p role={actionData === undefined ? undefined : 'alert'}>
          {t('account.confirmEmailChange.invalidBody')}
        </p>
        <p>{next}</p>
      </AuthPage>
    );
  }
  const old = loaderData.stage === 'confirm_old';
  return (
    <AuthPage
      title={t(old ? 'account.confirmEmailChange.oldTitle' : 'account.confirmEmailChange.newTitle')}
    >
      <p>{t(old ? 'account.confirmEmailChange.oldBody' : 'account.confirmEmailChange.newBody')}</p>
      {/* The token goes in the body; the address of the form carries none. */}
      <Form method="post" action="/confirm-email-change" className={styles.form}>
        <CsrfField />
        <input type="hidden" name="token" value={loaderData.token} />
        <Button type="submit" busy={busy} busyLabel={t('account.confirmEmailChange.busy')}>
          {t(old ? 'account.confirmEmailChange.oldSubmit' : 'account.confirmEmailChange.newSubmit')}
        </Button>
      </Form>
    </AuthPage>
  );
}
