import { LegalPage } from '../components/LegalPage.tsx';
import { privacyText, privacyUpdated } from '../content/privacy.tsx';
import { useTranslator } from '../lib/i18n.ts';
import { legalContext } from '../lib/legal.server.ts';

import type { Route } from './+types/privacy';

export function loader() {
  return legalContext;
}

/** The privacy policy, in the visitor's language. */
export default function Privacy({ loaderData }: Route.ComponentProps) {
  const { t, locale } = useTranslator();
  const Text = privacyText[locale];
  return (
    <LegalPage title={t('site.footer.privacy')} path="/privacy" updated={privacyUpdated}>
      <Text {...loaderData} />
    </LegalPage>
  );
}
