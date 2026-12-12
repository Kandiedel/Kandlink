import { defaultLocale, defaultTheme, getTranslator } from '@kandlink/i18n';
import { useRouteLoaderData } from 'react-router';

import type { loader } from '../root.tsx';
import type { AppTranslator, Preferences } from '@kandlink/i18n';

const defaultPreferences: Preferences = { locale: defaultLocale, theme: defaultTheme };

/**
 * Language and theme of the current request, as resolved by the root loader. Error pages
 * rendered without loader data fall back to the defaults.
 */
export function usePreferences(): Preferences {
  return useRouteLoaderData<typeof loader>('root')?.preferences ?? defaultPreferences;
}

/** The typed translator for the current language. */
export function useTranslator(): AppTranslator {
  return getTranslator(usePreferences().locale);
}
