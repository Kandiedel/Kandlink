import { locales, serializePreferenceCookie, themes } from '@kandlink/i18n';
import { z } from 'zod';

import { siteConfig } from './config.server.ts';

import type { PreferenceCookieOptions } from '@kandlink/i18n';

const cookieOptions: PreferenceCookieOptions = {
  domain: siteConfig.preferenceCookieDomain,
  secure: new URL(siteConfig.origins.app).protocol === 'https:',
};

const maxReturnToLength = 2048;

const localeSchema = z.enum(locales);
const themeSchema = z.enum(themes);

/** A switcher form submits exactly one preference plus the page to return to. */
const preferenceFormSchema = z.union([
  z.object({ locale: localeSchema, theme: z.undefined(), returnTo: z.string().optional() }),
  z.object({ theme: themeSchema, locale: z.undefined(), returnTo: z.string().optional() }),
]);

export interface PreferenceChange {
  readonly setCookie: string;
  readonly returnTo: string;
}

/** Validates a switcher submission; `undefined` means the form data is invalid. */
export function parsePreferenceChange(formData: FormData): PreferenceChange | undefined {
  const parsed = preferenceFormSchema.safeParse({
    locale: formValue(formData, 'locale'),
    theme: formValue(formData, 'theme'),
    returnTo: formValue(formData, 'returnTo'),
  });
  if (!parsed.success) {
    return undefined;
  }
  const change = parsed.data;
  return {
    setCookie:
      change.locale === undefined
        ? serializePreferenceCookie('theme', change.theme, cookieOptions)
        : serializePreferenceCookie('locale', change.locale, cookieOptions),
    returnTo: safeReturnPath(change.returnTo),
  };
}

/**
 * Only same-origin paths are accepted as redirect targets, so the form cannot be abused as
 * an open redirect (`//evil.example`, `/\evil.example`, absolute URLs). Anything else
 * returns to the start page.
 */
export function safeReturnPath(value: string | undefined): string {
  if (value === undefined || value.length > maxReturnToLength || !value.startsWith('/')) {
    return '/';
  }
  const { origin } = new URL(siteConfig.origins.app);
  const target = new URL(value, origin);
  return target.origin === origin ? `${target.pathname}${target.search}${target.hash}` : '/';
}

function formValue(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === 'string' ? value : undefined;
}
