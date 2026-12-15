import { locales, serializePreferenceCookie, themes } from '@kandlink/i18n';
import { z } from 'zod';

import { safeReturnPath } from './return-path.ts';

export interface PreferenceFormOptions {
  /** The app's public origin: decides `Secure` and which return paths are accepted. */
  readonly origin: string;
  /**
   * Domain of the preference cookies, so that every subdomain of the brand shares them
   * (`siteConfig.preferenceCookieDomain`). `undefined` makes them host-only.
   */
  readonly cookieDomain: string | undefined;
}

export interface PreferenceChange {
  readonly setCookie: string;
  readonly returnTo: string;
}

/** Validates a switcher submission; `undefined` means the form data is invalid. */
export type PreferenceFormParser = (formData: FormData) => PreferenceChange | undefined;

const localeSchema = z.enum(locales);
const themeSchema = z.enum(themes);

/** A switcher form submits exactly one preference plus the page to return to. */
const preferenceFormSchema = z.union([
  z.object({ locale: localeSchema, theme: z.undefined(), returnTo: z.string().optional() }),
  z.object({ theme: themeSchema, locale: z.undefined(), returnTo: z.string().optional() }),
]);

/** Reads the language and theme switchers of an app (see `PreferencesForm` in the apps). */
export function createPreferenceFormParser({
  origin,
  cookieDomain,
}: PreferenceFormOptions): PreferenceFormParser {
  const cookieOptions = { domain: cookieDomain, secure: new URL(origin).protocol === 'https:' };
  return (formData) => {
    const parsed = preferenceFormSchema.safeParse({
      locale: textValue(formData, 'locale'),
      theme: textValue(formData, 'theme'),
      returnTo: textValue(formData, 'returnTo'),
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
      returnTo: safeReturnPath(change.returnTo, origin),
    };
  };
}

function textValue(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === 'string' ? value : undefined;
}
