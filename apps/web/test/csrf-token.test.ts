import { describe, expect, it } from 'vitest';

import {
  checkRequestOrigin,
  createCsrfSeed,
  createCsrfToken,
  csrfCookieName,
  isCsrfSeed,
  isSafeMethod,
  serializeCsrfCookie,
  verifyCsrfToken,
} from '../app/lib/csrf-token.server.ts';

const secret = 'unit-test-secret-with-at-least-32-characters';
const appOrigin = 'https://app.example.test';

describe('CSRF seeds and tokens', () => {
  it('creates distinct 256-bit seeds', () => {
    const seeds = new Set(Array.from({ length: 50 }, createCsrfSeed));
    expect(seeds.size).toBe(50);
    for (const seed of seeds) {
      expect(isCsrfSeed(seed)).toBe(true);
    }
  });

  it('rejects malformed seeds', () => {
    expect(isCsrfSeed(undefined)).toBe(false);
    expect(isCsrfSeed('')).toBe(false);
    expect(isCsrfSeed('short')).toBe(false);
    expect(isCsrfSeed(`${createCsrfSeed()}; Domain=evil.example`)).toBe(false);
  });

  it('derives a stable token that differs from the seed', () => {
    const seed = createCsrfSeed();
    const token = createCsrfToken(secret, seed, '');
    expect(createCsrfToken(secret, seed, '')).toBe(token);
    expect(token).not.toBe(seed);
    expect(verifyCsrfToken(secret, seed, '', token)).toBe(true);
  });

  it('refuses tokens of other seeds, other keys and malformed input', () => {
    const seed = createCsrfSeed();
    const token = createCsrfToken(secret, seed, '');
    expect(verifyCsrfToken(secret, createCsrfSeed(), '', token)).toBe(false);
    expect(verifyCsrfToken(`${secret}-rotated`, seed, '', token)).toBe(false);
    expect(verifyCsrfToken(secret, seed, '', seed)).toBe(false);
    expect(verifyCsrfToken(secret, seed, '', undefined)).toBe(false);
    expect(verifyCsrfToken(secret, seed, '', `${token}x`)).toBe(false);
    expect(verifyCsrfToken(secret, seed, '', token.slice(1))).toBe(false);
  });

  it('binds tokens to the session they were issued for', () => {
    const seed = createCsrfSeed();
    const signedOut = createCsrfToken(secret, seed, '');
    const sessionA = createCsrfToken(secret, seed, 'session-a');
    expect(sessionA).not.toBe(signedOut);
    expect(verifyCsrfToken(secret, seed, 'session-a', sessionA)).toBe(true);
    expect(verifyCsrfToken(secret, seed, 'session-a', signedOut)).toBe(false);
    expect(verifyCsrfToken(secret, seed, 'session-b', sessionA)).toBe(false);
    expect(verifyCsrfToken(secret, seed, '', sessionA)).toBe(false);
  });
});

describe('checkRequestOrigin', () => {
  const check = (headers: Record<string, string>) =>
    checkRequestOrigin(new Headers(headers), appOrigin);

  it('accepts same-origin requests and clients that send neither header', () => {
    expect(check({ origin: appOrigin, 'sec-fetch-site': 'same-origin' })).toBe('ok');
    expect(check({ origin: appOrigin })).toBe('ok');
    expect(check({ 'sec-fetch-site': 'same-origin' })).toBe('ok');
    expect(check({})).toBe('ok');
  });

  it('rejects requests the browser marks as coming from elsewhere', () => {
    for (const site of ['cross-site', 'same-site', 'none']) {
      expect(check({ origin: appOrigin, 'sec-fetch-site': site })).toBe('cross-origin-fetch');
    }
  });

  it('rejects foreign, opaque and look-alike origins', () => {
    for (const origin of [
      'https://evil.example',
      'null',
      'http://app.example.test',
      'https://app.example.test:8443',
      'https://app.example.test.evil.example',
      'https://example.test',
    ]) {
      expect(check({ origin })).toBe('foreign-origin');
    }
  });
});

describe('CSRF cookie', () => {
  it('uses the __Host- prefix and Secure over https', () => {
    const seed = createCsrfSeed();
    expect(csrfCookieName(true)).toBe('__Host-csrf');
    expect(serializeCsrfCookie(seed, true)).toBe(
      `__Host-csrf=${seed}; Path=/; HttpOnly; SameSite=Lax; Secure`,
    );
  });

  it('falls back to a plain name for local http development', () => {
    const seed = createCsrfSeed();
    expect(serializeCsrfCookie(seed, false)).toBe(`csrf=${seed}; Path=/; HttpOnly; SameSite=Lax`);
  });

  it('refuses values that could inject cookie attributes', () => {
    expect(() => serializeCsrfCookie('x; Domain=evil.example', true)).toThrow(TypeError);
  });
});

describe('isSafeMethod', () => {
  it('only exempts methods that never change state', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'get']) {
      expect(isSafeMethod(method)).toBe(true);
    }
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(isSafeMethod(method)).toBe(false);
    }
  });
});
