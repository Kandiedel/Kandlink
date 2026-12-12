import { Link } from 'react-router';

import { AuthPage } from '../components/AuthPage.tsx';
import { useTranslator } from '../lib/i18n.ts';
import { redirectSignedIn } from '../lib/session.server.ts';

import type { Route } from './+types/signup-done';

export function loader({ context }: Route.LoaderArgs) {
  redirectSignedIn(context);
  return null;
}

/** Shown after every sign-up, whether the address was new or not. */
export default function SignUpDone() {
  const { t } = useTranslator();
  return (
    <AuthPage title={t('auth.signUpDone.title')}>
      <p>{t('auth.signUpDone.body')}</p>
      <p>
        <Link to="/login">{t('auth.signUpDone.signInLink')}</Link>
      </p>
    </AuthPage>
  );
}
