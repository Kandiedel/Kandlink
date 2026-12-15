import { LegalPage } from '../components/LegalPage.tsx';
import { imprintText, imprintUpdated } from '../content/imprint.tsx';
import { useTranslator } from '../lib/i18n.ts';
import { legalContext } from '../lib/legal.server.ts';

import type { Route } from './+types/imprint';

export function loader() {
  return legalContext;
}

/** The imprint (legal notice), in the visitor's language. */
export default function Imprint({ loaderData }: Route.ComponentProps) {
  const { t, locale } = useTranslator();
  const Text = imprintText[locale];
  return (
    <LegalPage title={t('site.footer.imprint')} path="/imprint" updated={imprintUpdated}>
      <Text {...loaderData} />
    </LegalPage>
  );
}
