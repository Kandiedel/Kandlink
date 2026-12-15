import { describe, expect, it } from 'vitest';

import { createPreferenceFormParser } from '../../src/http/preferences.ts';

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(entries)) {
    data.set(name, value);
  }
  return data;
}

describe('createPreferenceFormParser', () => {
  const parse = createPreferenceFormParser({
    origin: 'https://www.example.test',
    cookieDomain: 'example.test',
  });

  it('turns a language choice into a shared, secure cookie and a safe return path', () => {
    const change = parse(form({ locale: 'de', returnTo: '/privacy' }));
    expect(change?.returnTo).toBe('/privacy');
    expect(change?.setCookie).toMatch(/^lang=de;/);
    expect(change?.setCookie).toContain('Domain=example.test');
    expect(change?.setCookie).toContain('Secure');
  });

  it('accepts a theme choice and sends foreign return paths to the start page', () => {
    const change = parse(form({ theme: 'light', returnTo: '//evil.example/' }));
    expect(change?.setCookie).toMatch(/^theme=light;/);
    expect(change?.returnTo).toBe('/');
  });

  it('rejects unknown values and forms that change both preferences at once', () => {
    expect(parse(form({ locale: 'fr' }))).toBeUndefined();
    expect(parse(form({ theme: 'dark; Domain=evil.example' }))).toBeUndefined();
    expect(parse(form({ locale: 'de', theme: 'dark' }))).toBeUndefined();
    expect(parse(form({}))).toBeUndefined();
  });

  it('keeps cookies host-only and not Secure for a local http origin', () => {
    const local = createPreferenceFormParser({
      origin: 'http://localhost:5170',
      cookieDomain: undefined,
    });
    const cookie = local(form({ locale: 'en' }))?.setCookie ?? '';
    expect(cookie).not.toContain('Domain=');
    expect(cookie).not.toContain('Secure');
  });
});
