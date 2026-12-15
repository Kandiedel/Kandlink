import { defaultLocale, defaultTheme, getTranslator, isLocale, isTheme } from '@kandlink/i18n';
import { isRouteErrorResponse, useRouteError, useRouteLoaderData } from 'react-router';

import type { loader } from '../root.tsx';
import type { AppTranslator, Preferences } from '@kandlink/i18n';

const defaultPreferences: Preferences = { locale: defaultLocale, theme: defaultTheme };

/**
 * Language and theme of the current request, as resolved by the root loader. Requests refused
 * before the root loader ran (CSRF, rate limit, invalid form) carry them in the thrown
 * response instead (`requestError`). Anything else falls back to the defaults.
 */
export function usePreferences(): Preferences {
  const loaderPreferences = useRouteLoaderData<typeof loader>('root')?.preferences;
  const error = useRouteError();
  return loaderPreferences ?? preferencesOf(error) ?? defaultPreferences;
}

/** The typed translator for the current language. */
export function useTranslator(): AppTranslator {
  return getTranslator(usePreferences().locale);
}

/** Reads the preferences of a `requestError` response; validated, since it is just data. */
function preferencesOf(error: unknown): Preferences | undefined {
  if (!isRouteErrorResponse(error)) {
    return undefined;
  }
  const value: unknown = error.data;
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const locale: unknown = Reflect.get(value, 'locale');
  const theme: unknown = Reflect.get(value, 'theme');
  return isLocale(locale) && isTheme(theme) ? { locale, theme } : undefined;
}
