import { describe, expect, it } from 'vitest';

import {
  applySecurityHeaders,
  contentSecurityPolicy,
  createNonce,
} from '../../src/http/security-headers.ts';

const production = { nonce: 'abc123', https: true, development: false };

function directives(policy: string): Map<string, string> {
  return new Map(
    policy.split('; ').map((directive) => {
      const [name = '', ...sources] = directive.split(' ');
      return [name, sources.join(' ')];
    }),
  );
}

describe('contentSecurityPolicy (production)', () => {
  const policy = directives(contentSecurityPolicy(production));

  it('allows scripts only from the own origin and with the request nonce', () => {
    expect(policy.get('script-src')).toBe("'self' 'nonce-abc123'");
  });

  it('never allows inline styles, inline scripts or eval', () => {
    expect(contentSecurityPolicy(production)).not.toMatch(
      /unsafe-inline|unsafe-eval|unsafe-hashes/,
    );
    expect(policy.get('style-src')).toBe("'self'");
  });

  it('forbids framing, plugins, base tag changes and foreign form targets', () => {
    expect(policy.get('frame-ancestors')).toBe("'none'");
    expect(policy.get('object-src')).toBe("'none'");
    expect(policy.get('base-uri')).toBe("'none'");
    expect(policy.get('form-action')).toBe("'self'");
    expect(policy.get('default-src')).toBe("'self'");
    expect(policy.get('connect-src')).toBe("'self'");
  });

  it('upgrades insecure requests only over https', () => {
    expect(policy.has('upgrade-insecure-requests')).toBe(true);
    const http = directives(contentSecurityPolicy({ ...production, https: false }));
    expect(http.has('upgrade-insecure-requests')).toBe(false);
  });
});

describe('contentSecurityPolicy (form targets)', () => {
  it('adds the listed origins to form-action and nothing else', () => {
    const policy = directives(
      contentSecurityPolicy({ ...production, formActions: ['https://app.example.test'] }),
    );
    expect(policy.get('form-action')).toBe("'self' https://app.example.test");
    expect(policy.get('default-src')).toBe("'self'");
  });

  it('refuses anything that is not a bare http(s) origin', () => {
    for (const formAction of [
      'https://app.example.test/login',
      'https://app.example.test; script-src *',
      'javascript:alert(1)',
      'https://*.example.test',
    ]) {
      expect(() => contentSecurityPolicy({ ...production, formActions: [formAction] })).toThrow();
    }
  });
});

describe('contentSecurityPolicy (Vite dev server)', () => {
  it('relaxes only styles and the hot reload socket', () => {
    const dev = directives(contentSecurityPolicy({ ...production, development: true }));
    const prod = directives(contentSecurityPolicy(production));
    expect(dev.get('style-src')).toBe("'self' 'unsafe-inline'");
    expect(dev.get('connect-src')).toBe("'self' ws:");
    for (const [name, sources] of prod) {
      if (name !== 'style-src' && name !== 'connect-src') {
        expect(dev.get(name), name).toBe(sources);
      }
    }
  });
});

describe('applySecurityHeaders', () => {
  it('sets the full header set, with HSTS over https', () => {
    const headers = new Headers();
    applySecurityHeaders(headers, production);
    expect(Object.fromEntries(headers)).toMatchObject({
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'same-origin',
      'cross-origin-opener-policy': 'same-origin',
      'cross-origin-resource-policy': 'same-origin',
      'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
    });
    expect(headers.get('permissions-policy')).toContain('camera=()');
    expect(headers.get('content-security-policy')).toContain("'nonce-abc123'");
  });

  it('omits HSTS over plain http', () => {
    const headers = new Headers();
    applySecurityHeaders(headers, { ...production, https: false });
    expect(headers.has('strict-transport-security')).toBe(false);
  });
});

describe('createNonce', () => {
  it('returns 128 random bits, base64 encoded, different every time', () => {
    const nonces = new Set(Array.from({ length: 100 }, createNonce));
    expect(nonces.size).toBe(100);
    for (const nonce of nonces) {
      expect(Buffer.from(nonce, 'base64')).toHaveLength(16);
    }
  });
});
