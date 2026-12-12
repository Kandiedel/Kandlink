import { locales, serializePreferenceCookie, themes } from '@kandlink/i18n';
import { z } from 'zod';

import { siteConfig } from './config.server.ts';
import { formValue, safeReturnPath } from './forms.server.ts';

import type { PreferenceCookieOptions } from '@kandlink/i18n';

const cookieOptions: PreferenceCookieOptions = {
  domain: siteConfig.preferenceCookieDomain,
  secure: new URL(siteConfig.origins.app).protocol === 'https:',
};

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
