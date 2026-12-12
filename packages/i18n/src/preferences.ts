import { z } from 'zod';

import { localeSchema } from './locales.ts';
import { negotiateLocale } from './negotiate.ts';

import type { Locale } from './locales.ts';

/**
 * Theme choices. `system` (the default) follows the device's `prefers-color-scheme`; `dark`
 * and `light` force a theme. The server renders the choice as `<html data-theme>`, and the
 * stylesheet resolves `system` with a media query, so the first paint is already correct.
 */
export const themes = ['system', 'dark', 'light'] as const;

export type Theme = (typeof themes)[number];

export const defaultTheme: Theme = 'system';

export const themeSchema = z.enum(themes);

export interface Preferences {
  readonly locale: Locale;
  readonly theme: Theme;
}

/**
 * Cookie names. The values are not sensitive and are shared by the site and the app, so
 * the cookies use the parent domain and cannot carry the `__Host-` prefix.
 */
export const preferenceCookieNames = {
  locale: 'lang',
  theme: 'theme',
} as const satisfies Record<keyof Preferences, string>;

const preferenceSchemas = {
  locale: localeSchema,
  theme: themeSchema,
} as const;

/** One year: long enough to feel permanent, well below the 400-day browser cap. */
export const preferenceCookieMaxAge = 60 * 60 * 24 * 365;

export interface PreferenceCookieOptions {
  /** `preferenceCookieDomain` from the site config; `undefined` keeps the cookie host-only. */
  readonly domain: string | undefined;
  /** `true` whenever the page is served over https. */
  readonly secure: boolean;
}

/**
 * Reads language and theme for a request. Language: valid cookie, then `Accept-Language`,
 * then English. Theme: valid cookie, then `system`. Invalid cookie values are ignored.
 */
export function resolvePreferences(headers: Headers): Preferences {
  const cookieHeader = headers.get('cookie');
  const locale = localeSchema.safeParse(readCookie(cookieHeader, preferenceCookieNames.locale));
  const theme = themeSchema.safeParse(readCookie(cookieHeader, preferenceCookieNames.theme));
  return {
    locale: locale.success ? locale.data : negotiateLocale(headers.get('accept-language')),
    theme: theme.success ? theme.data : defaultTheme,
  };
}

/** Builds the `Set-Cookie` value that stores one preference. */
export function serializePreferenceCookie<Key extends keyof Preferences>(
  key: Key,
  value: Preferences[Key],
  options: PreferenceCookieOptions,
): string {
  const validated = preferenceSchemas[key].parse(value);
  return [
    `${preferenceCookieNames[key]}=${validated}`,
    'Path=/',
    `Max-Age=${String(preferenceCookieMaxAge)}`,
    ...(options.domain === undefined ? [] : [`Domain=${options.domain}`]),
    'SameSite=Lax',
    'HttpOnly',
    ...(options.secure ? ['Secure'] : []),
  ].join('; ');
}

/** Returns the first cookie called `name` in a `Cookie` header, if any. */
export function readCookie(cookieHeader: string | null, name: string): string | undefined {
  if (cookieHeader === null) {
    return undefined;
  }
  for (const pair of cookieHeader.split(';')) {
    const separator = pair.indexOf('=');
    if (separator !== -1 && pair.slice(0, separator).trim() === name) {
      return pair.slice(separator + 1).trim();
    }
  }
  return undefined;
}
