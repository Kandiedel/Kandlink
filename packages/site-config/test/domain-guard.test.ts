import { describe, expect, it } from 'vitest';

import { extractDomains, findDomains, isAllowedPath } from '../src/domain-guard.ts';

describe('extractDomains', () => {
  it('collects URL hosts and email domains, ignoring comments and local hosts', () => {
    const envFile = [
      '# SITE_ORIGIN=https://commented.example',
      'SITE_ORIGIN=https://example.com',
      'APP_ORIGIN=https://app.example.com',
      'SHORT_LINK_ORIGIN=https://short.example',
      'DEV_ORIGIN=http://localhost:5173',
      'MAIL_FROM_ADDRESS=no-reply@mail.example.com',
      'BRAND_NAME=Brand',
      'DATABASE_URL=postgres://user:pass@db.internal:5432/app',
      '',
    ].join('\n');

    expect(extractDomains(envFile)).toEqual([
      'app.example.com',
      'example.com',
      'mail.example.com',
      'short.example',
    ]);
  });
});

describe('findDomains', () => {
  const domains = ['example.com', 'short.example'];

  it('reports domains with file and line', () => {
    const content = ['const a = 1;', "const url = 'https://short.example/abc';", ''].join('\n');

    expect(findDomains(domains, 'apps/web/x.ts', content)).toEqual([
      { path: 'apps/web/x.ts', line: 2, domain: 'short.example' },
    ]);
  });

  it('matches subdomains, upper case and email domains', () => {
    const content = ['APP.Example.COM', 'hello@example.com'].join('\n');

    expect(findDomains(domains, 'f.md', content).map((finding) => finding.line)).toEqual([1, 2]);
  });

  it('ignores longer labels that merely contain a domain', () => {
    const content = ['notexample.com', 'example.community', 'short.examples'].join('\n');

    expect(findDomains(domains, 'f.md', content)).toEqual([]);
  });
});

describe('isAllowedPath', () => {
  it.each([
    ['.env.example', true],
    ['packages/site-config/src/config.ts', true],
    ['docs/deployment.md', true],
    ['apps/web/app/root.tsx', false],
    ['packages/core/src/links.ts', false],
    ['README.md', false],
    ['.env.example.bak', false],
  ])('%s → %s', (path, expected) => {
    expect(isAllowedPath(path)).toBe(expected);
  });
});
