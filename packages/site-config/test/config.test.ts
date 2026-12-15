import { describe, expect, it } from 'vitest';

import {
  absoluteUrl,
  brandNames,
  InvalidEnvironmentError,
  isOwnHostname,
  loadSiteConfig,
  shortLinkUrl,
} from '../src/index.ts';

import type { EnvSource } from '../src/index.ts';

// Reserved example domains keep these tests independent of the real configuration.
const validEnv = {
  NODE_ENV: 'production',
  BRAND_NAME: 'Brand',
  BRAND_PARENT_NAME: 'Parent',
  BRAND_PARENT_URL: 'https://parent.example',
  BRAND_API_KEY_PREFIX: 'tb',
  SITE_ORIGIN: 'https://example.com',
  APP_ORIGIN: 'https://app.example.com',
  API_ORIGIN: 'https://api.example.com',
  SHORT_LINK_ORIGIN: 'https://short.example',
  MAIL_PROVIDER: 'resend',
  MAIL_FROM_ADDRESS: 'no-reply@mail.example.com',
  MAIL_FROM_NAME: 'Brand',
} satisfies EnvSource;

function issuesFor(env: EnvSource): readonly string[] {
  try {
    loadSiteConfig(env);
  } catch (error) {
    if (error instanceof InvalidEnvironmentError) {
      return error.issues;
    }
    throw error;
  }
  throw new Error('expected loadSiteConfig to throw');
}

describe('loadSiteConfig', () => {
  it('derives origins, hosts and settings from a valid environment', () => {
    const config = loadSiteConfig(validEnv);

    expect(config.origins).toEqual({
      site: 'https://example.com',
      app: 'https://app.example.com',
      api: 'https://api.example.com',
      shortLink: 'https://short.example',
    });
    expect(config.hosts.shortLink).toBe('short.example');
    expect(config.brand).toEqual({
      name: 'Brand',
      parentName: 'Parent',
      parentUrl: 'https://parent.example',
      apiKeyPrefix: 'tb',
    });
    expect(config.mail).toEqual({
      provider: 'resend',
      fromAddress: 'no-reply@mail.example.com',
      fromName: 'Brand',
      abuseReportAddress: null,
    });
  });

  it('reads an optional address for abuse reports, empty meaning none', () => {
    expect(
      loadSiteConfig({ ...validEnv, ABUSE_REPORT_EMAIL: ' abuse@example.com ' }).mail
        .abuseReportAddress,
    ).toBe('abuse@example.com');
    expect(loadSiteConfig({ ...validEnv, ABUSE_REPORT_EMAIL: '' }).mail.abuseReportAddress).toBe(
      null,
    );
    expect(issuesFor({ ...validEnv, ABUSE_REPORT_EMAIL: 'abuse' })).toEqual([
      'ABUSE_REPORT_EMAIL: must be an email address',
    ]);
  });

  it('normalizes a trailing slash and upper-case hosts', () => {
    const config = loadSiteConfig({ ...validEnv, SITE_ORIGIN: 'https://EXAMPLE.com/' });

    expect(config.origins.site).toBe('https://example.com');
  });

  it('returns a deeply frozen object', () => {
    const config = loadSiteConfig(validEnv);

    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config.origins)).toBe(true);
    expect(Object.isFrozen(config.ownHostnames)).toBe(true);
  });

  it('shares preference cookies through the site host', () => {
    expect(loadSiteConfig(validEnv).preferenceCookieDomain).toBe('example.com');
  });

  it('uses host-only preference cookies when site and app share a host name', () => {
    const config = loadSiteConfig({
      ...validEnv,
      NODE_ENV: 'development',
      SITE_ORIGIN: 'http://localhost:5173',
      APP_ORIGIN: 'http://localhost:5174',
      API_ORIGIN: 'http://localhost:5175',
      SHORT_LINK_ORIGIN: 'http://localhost:5176',
    });

    expect(config.preferenceCookieDomain).toBeUndefined();
  });

  it('lists every own host name once, including the www alias', () => {
    expect(loadSiteConfig(validEnv).ownHostnames).toEqual([
      'example.com',
      'www.example.com',
      'app.example.com',
      'api.example.com',
      'short.example',
    ]);
  });

  it('reports every missing variable by name', () => {
    const issues = issuesFor({});

    expect(issues).toHaveLength(Object.keys(validEnv).length);
    expect(issues).toContain('SITE_ORIGIN: is required');
    expect(issues).toContain('NODE_ENV: must be one of: development, test, production');
  });

  it('never echoes variable values in error messages', () => {
    const secretLookingValue = 'https://user:s3cr3t@example.com';
    const issues = issuesFor({ ...validEnv, SITE_ORIGIN: secretLookingValue });

    expect(issues.join('\n')).not.toContain('s3cr3t');
    expect(issues).toEqual([
      'SITE_ORIGIN: must be an origin without path, query, fragment or credentials',
    ]);
  });

  it.each([
    ['a path', 'https://example.com/app'],
    ['a query', 'https://example.com?x=1'],
    ['a fragment', 'https://example.com#top'],
  ])('rejects origins with %s', (_label, value) => {
    expect(issuesFor({ ...validEnv, APP_ORIGIN: value })).toEqual([
      'APP_ORIGIN: must be an origin without path, query, fragment or credentials',
    ]);
  });

  it('rejects non-http schemes', () => {
    expect(issuesFor({ ...validEnv, API_ORIGIN: 'ftp://api.example.com' })).toEqual([
      'API_ORIGIN: must be an absolute http(s) URL',
    ]);
  });

  it('rejects an invalid sender address', () => {
    expect(issuesFor({ ...validEnv, MAIL_FROM_ADDRESS: 'not-an-email' })).toEqual([
      'MAIL_FROM_ADDRESS: must be an email address',
    ]);
  });

  it.each(['k', 'KL', 'k1', 'toolongpx', 'k_l'])('rejects the API key prefix %s', (prefix) => {
    expect(issuesFor({ ...validEnv, BRAND_API_KEY_PREFIX: prefix })).toEqual([
      'BRAND_API_KEY_PREFIX: must be 2 to 8 lower-case letters',
    ]);
  });

  it('requires https in production', () => {
    expect(issuesFor({ ...validEnv, APP_ORIGIN: 'http://app.example.com' })).toEqual([
      'app origin: must use https in production',
    ]);
  });

  it('writes mails to disk only outside production', () => {
    expect(issuesFor({ ...validEnv, MAIL_PROVIDER: 'file' })).toEqual([
      'MAIL_PROVIDER: "file" only writes mails to disk and is not allowed in production',
    ]);
    const development = {
      ...validEnv,
      NODE_ENV: 'development',
      MAIL_PROVIDER: 'file',
    } satisfies EnvSource;
    expect(loadSiteConfig(development).mail.provider).toBe('file');
  });

  it('requires distinct hosts', () => {
    expect(issuesFor({ ...validEnv, API_ORIGIN: 'https://app.example.com' })).toEqual([
      'SITE_ORIGIN, APP_ORIGIN, API_ORIGIN and SHORT_LINK_ORIGIN must use different hosts',
    ]);
  });

  it('requires distinct ports for local origins, which all run on this machine', () => {
    const local = {
      ...validEnv,
      NODE_ENV: 'development',
      MAIL_PROVIDER: 'file',
      SITE_ORIGIN: 'http://site.localhost:5174',
      APP_ORIGIN: 'http://app.site.localhost:5173',
      API_ORIGIN: 'https://api.example.com',
      SHORT_LINK_ORIGIN: 'http://short.localhost:5173',
    } satisfies EnvSource;
    expect(issuesFor(local)).toEqual([
      'SITE_ORIGIN, APP_ORIGIN, API_ORIGIN and SHORT_LINK_ORIGIN: local origins (localhost, *.localhost) must use different ports',
    ]);
    expect(
      loadSiteConfig({ ...local, SHORT_LINK_ORIGIN: 'http://short.localhost:5176' }).origins
        .shortLink,
    ).toBe('http://short.localhost:5176');
  });

  it('requires the app to be a subdomain of the site', () => {
    expect(issuesFor({ ...validEnv, APP_ORIGIN: 'https://app.other.example' })).toEqual([
      'APP_ORIGIN: must be a subdomain of SITE_ORIGIN so that preferences can be shared',
    ]);
  });
});

describe('URL helpers', () => {
  const config = loadSiteConfig(validEnv);

  it('builds short link URLs and encodes the code', () => {
    expect(shortLinkUrl(config, 'k7xQp2m')).toBe('https://short.example/k7xQp2m');
    expect(shortLinkUrl(config, 'a/b')).toBe('https://short.example/a%2Fb');
  });

  it('builds absolute URLs on a configured origin', () => {
    expect(absoluteUrl(config.origins.app, '/links?page=2')).toBe(
      'https://app.example.com/links?page=2',
    );
  });

  it('refuses protocol-relative paths that would switch hosts', () => {
    expect(() => absoluteUrl(config.origins.app, '//evil.example/x')).toThrow(TypeError);
  });

  it.each([
    ['example.com', true],
    ['WWW.Example.com.', true],
    ['short.example', true],
    ['sub.app.example.com', true],
    ['example.com.evil.example', false],
    ['notexample.com', false],
  ])('isOwnHostname(%s) is %s', (hostname, expected) => {
    expect(isOwnHostname(config, hostname)).toBe(expected);
  });
});

describe('link blocklist', () => {
  it('is empty when unset or blank', () => {
    expect(loadSiteConfig(validEnv).links.blockedDomains).toEqual([]);
    expect(
      loadSiteConfig({ ...validEnv, LINK_BLOCKED_DOMAINS: ' , ' }).links.blockedDomains,
    ).toEqual([]);
  });

  it('normalizes the entries and drops duplicates', () => {
    const config = loadSiteConfig({
      ...validEnv,
      LINK_BLOCKED_DOMAINS: ' Bad.Example , evil.example., bad.example,xn--bcher-kva.example',
    });
    expect(config.links.blockedDomains).toEqual([
      'bad.example',
      'evil.example',
      'xn--bcher-kva.example',
    ]);
    expect(Object.isFrozen(config.links.blockedDomains)).toBe(true);
  });

  it('refuses entries that are not host names, without echoing them', () => {
    const issues = issuesFor({
      ...validEnv,
      LINK_BLOCKED_DOMAINS: 'ok.example, https://bad.example, localhost, bad_name.example',
    });
    expect(issues).toEqual([
      'LINK_BLOCKED_DOMAINS: must be a comma-separated list of host names (3 invalid)',
    ]);
  });
});

describe('brandNames', () => {
  it('lists the product and parent brand in lower case', () => {
    expect([...brandNames(loadSiteConfig(validEnv).brand)]).toEqual(['brand', 'parent']);
  });
});
