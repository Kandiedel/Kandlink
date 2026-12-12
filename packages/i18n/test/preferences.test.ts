import { describe, expect, it } from 'vitest';

import {
  isLocale,
  isTheme,
  readCookie,
  resolvePreferences,
  serializePreferenceCookie,
} from '../src/index.ts';

function headers(values: Record<string, string>): Headers {
  return new Headers(values);
}

describe('resolvePreferences', () => {
  it('defaults to English and the system theme without cookies or language header', () => {
    expect(resolvePreferences(headers({}))).toEqual({ locale: 'en', theme: 'system' });
  });

  it('negotiates the language from Accept-Language without a cookie', () => {
    expect(resolvePreferences(headers({ 'accept-language': 'de-DE,de;q=0.9' }))).toEqual({
      locale: 'de',
      theme: 'system',
    });
  });

  it('prefers valid cookies over the language header', () => {
    const request = headers({ cookie: 'lang=en; theme=light', 'accept-language': 'de' });
    expect(resolvePreferences(request)).toEqual({ locale: 'en', theme: 'light' });
  });

  it.each(['system', 'dark', 'light'] as const)('accepts the %s theme from the cookie', (theme) => {
    expect(resolvePreferences(headers({ cookie: `theme=${theme}` })).theme).toBe(theme);
  });

  it('ignores invalid cookie values', () => {
    const request = headers({ cookie: 'lang=fr; theme=neon', 'accept-language': 'de' });
    expect(resolvePreferences(request)).toEqual({ locale: 'de', theme: 'system' });
  });
});

describe('serializePreferenceCookie', () => {
  it('builds a shared, long-lived, HttpOnly cookie', () => {
    expect(serializePreferenceCookie('locale', 'de', { domain: 'example.com', secure: true })).toBe(
      'lang=de; Path=/; Max-Age=31536000; Domain=example.com; SameSite=Lax; HttpOnly; Secure',
    );
  });

  it('stays host-only without a domain and drops Secure on plain http', () => {
    expect(serializePreferenceCookie('theme', 'light', { domain: undefined, secure: false })).toBe(
      'theme=light; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly',
    );
  });

  it('refuses values outside the allowed set', () => {
    const options = { domain: undefined, secure: true };
    const value: unknown = 'neon; Domain=evil.test';
    // @ts-expect-error -- only known themes compile; the runtime check guards untyped input.
    expect(() => serializePreferenceCookie('theme', value, options)).toThrow();
  });
});

describe('readCookie', () => {
  it.each([
    [null, undefined],
    ['', undefined],
    ['theme=light', 'light'],
    ['a=1; theme=light; b=2', 'light'],
    ['  theme = light ', 'light'],
    ['mytheme=light', undefined],
    ['theme', undefined],
    ['theme=light; theme=dark', 'light'],
  ] as const)('%j → %s', (header, expected) => {
    expect(readCookie(header, 'theme')).toBe(expected);
  });
});

describe('allowlist guards', () => {
  it.each(['en', 'de'])('accepts the locale %s', (value) => {
    expect(isLocale(value)).toBe(true);
  });

  it.each(['system', 'dark', 'light'])('accepts the theme %s', (value) => {
    expect(isTheme(value)).toBe(true);
  });

  it.each(['EN', 'fr', '', 'toString', '__proto__', undefined, null, 1])('rejects %j', (value) => {
    expect(isLocale(value)).toBe(false);
    expect(isTheme(value)).toBe(false);
  });
});
