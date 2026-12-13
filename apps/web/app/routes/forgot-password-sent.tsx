import { Link } from 'react-router';

import { AuthPage } from '../components/AuthPage.tsx';
import { defaultPasswordResetPolicy, passwordResetMinutes } from '../lib/accounts.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { redirectSignedIn } from '../lib/session.server.ts';

import type { Route } from './+types/forgot-password-sent';

export function loader({ context }: Route.LoaderArgs) {
  redirectSignedIn(context);
  return { minutes: passwordResetMinutes(defaultPasswordResetPolicy) };
}

/** Shown after every request, whether the address has an account or not. */
export default function ForgotPasswordSent({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslator();
  return (
    <AuthPage title={t('auth.forgotPasswordSent.title')}>
      <p>{t('auth.forgotPasswordSent.body', { count: loaderData.minutes })}</p>
      <p>
        <Link to="/login">{t('auth.forgotPasswordSent.signInLink')}</Link>
      </p>
    </AuthPage>
  );
}
