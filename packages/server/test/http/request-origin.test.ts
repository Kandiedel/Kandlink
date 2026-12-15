import { describe, expect, it } from 'vitest';

import { checkRequestOrigin } from '../../src/http/request-origin.ts';

const appOrigin = 'https://app.example.test';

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

  it('refuses requests without either header when an app requires them', () => {
    const strict = (headers: Record<string, string>) =>
      checkRequestOrigin(new Headers(headers), appOrigin, { requireHeaders: true });
    expect(strict({})).toBe('missing-origin');
    expect(strict({ origin: appOrigin })).toBe('ok');
    expect(strict({ 'sec-fetch-site': 'same-origin' })).toBe('ok');
    expect(strict({ origin: 'https://evil.example' })).toBe('foreign-origin');
  });
});
