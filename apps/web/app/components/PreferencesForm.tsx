import { locales, themes } from '@kandlink/i18n';
import { SegmentedChoice } from '@kandlink/ui';
import { Form, useLocation } from 'react-router';

import { usePreferences, useTranslator } from '../lib/i18n.ts';

import { CsrfField } from './CsrfField.tsx';

/**
 * Language and theme switchers. Plain forms: without JavaScript each button posts and the
 * server redirects back; with JavaScript React Router submits in the background and the
 * page updates in place.
 */
export function PreferencesForm({ className }: { readonly className?: string | undefined }) {
  const { locale, theme } = usePreferences();
  const { t } = useTranslator();
  const location = useLocation();
  const returnTo = `${location.pathname}${location.search}`;

  return (
    <section className={className} aria-label={t('preferences.title')}>
      <Form method="post" action="/preferences" preventScrollReset>
        <CsrfField />
        <input type="hidden" name="returnTo" value={returnTo} />
        <SegmentedChoice
          label={t('preferences.language.label')}
          name="locale"
          value={locale}
          options={locales.map((option) => ({
            value: option,
            label: t(`preferences.language.option.${option}`),
            lang: option,
          }))}
        />
      </Form>
      <Form method="post" action="/preferences" preventScrollReset>
        <CsrfField />
        <input type="hidden" name="returnTo" value={returnTo} />
        <SegmentedChoice
          label={t('preferences.theme.label')}
          name="theme"
          value={theme}
          options={themes.map((option) => ({
            value: option,
            label: t(`preferences.theme.option.${option}`),
          }))}
        />
      </Form>
    </section>
  );
}
