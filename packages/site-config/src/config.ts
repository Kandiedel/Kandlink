import { InvalidEnvironmentError, parseEnv } from './env.ts';
import { siteEnvSchema } from './schema.ts';

import type { EnvSource } from './env.ts';
import type { SiteEnv } from './schema.ts';

export type NodeEnvironment = SiteEnv['NODE_ENV'];

export interface Origins {
  /** Product website, e.g. `https://example.com`. */
  readonly site: string;
  /** Web app, e.g. `https://app.example.com`. */
  readonly app: string;
  /** Public REST API, e.g. `https://api.example.com`. */
  readonly api: string;
  /** Short link domain that only serves redirects, e.g. `https://ex.ample`. */
  readonly shortLink: string;
}

export type Hosts = { readonly [Key in keyof Origins]: string };

export interface SiteConfig {
  readonly environment: NodeEnvironment;
  readonly brand: {
    readonly name: string;
    readonly parentName: string;
    readonly parentUrl: string;
    /** First part of every API key, e.g. `kl` in `kl_AbCd2345_…`. */
    readonly apiKeyPrefix: string;
  };
  readonly origins: Origins;
  /** Host names (including a non-default port, if any) of every origin. */
  readonly hosts: Hosts;
  /**
   * Host names (without port) that belong to this installation, including the `www.` alias
   * of the site. Short links must never point to one of these or their subdomains
   * (redirect loops, phishing through the own domain).
   */
  readonly ownHostnames: readonly string[];
  /**
   * `Domain` attribute for non-sensitive preference cookies (language, theme) shared by the
   * site and the app. `undefined` means a host-only cookie, used when both share one host.
   */
  readonly preferenceCookieDomain: string | undefined;
  readonly mail: {
    readonly provider: SiteEnv['MAIL_PROVIDER'];
    readonly fromAddress: string;
    readonly fromName: string;
    /** Where notices about new abuse reports go (`ABUSE_REPORT_EMAIL`); `null` for none. */
    readonly abuseReportAddress: string | null;
  };
  readonly links: {
    /**
     * Host names that short links must not point to, each including its subdomains
     * (`LINK_BLOCKED_DOMAINS`). Lower case, without a trailing dot.
     */
    readonly blockedDomains: readonly string[];
  };
}

/**
 * Reads, validates and derives the site configuration. Call once at startup; an invalid
 * configuration throws `InvalidEnvironmentError` so that the process refuses to start.
 */
export function loadSiteConfig(source: EnvSource): SiteConfig {
  const env = parseEnv(siteEnvSchema, source);
  const urls = {
    site: env.SITE_ORIGIN,
    app: env.APP_ORIGIN,
    api: env.API_ORIGIN,
    shortLink: env.SHORT_LINK_ORIGIN,
  };

  const issues = [
    ...requireHttpsInProduction(env.NODE_ENV, { ...urls, brandParent: env.BRAND_PARENT_URL }),
    ...requireDistinctHosts(urls),
    ...requireDistinctLocalPorts(urls),
    ...requireRealMailInProduction(env.NODE_ENV, env.MAIL_PROVIDER),
  ];
  const cookieDomain = derivePreferenceCookieDomain(urls.site, urls.app);
  if (cookieDomain.issue !== undefined) {
    issues.push(cookieDomain.issue);
  }
  if (issues.length > 0) {
    throw new InvalidEnvironmentError(issues);
  }

  return deepFreeze({
    environment: env.NODE_ENV,
    brand: {
      name: env.BRAND_NAME,
      parentName: env.BRAND_PARENT_NAME,
      parentUrl: env.BRAND_PARENT_URL.origin,
      apiKeyPrefix: env.BRAND_API_KEY_PREFIX,
    },
    origins: {
      site: urls.site.origin,
      app: urls.app.origin,
      api: urls.api.origin,
      shortLink: urls.shortLink.origin,
    },
    hosts: {
      site: urls.site.host,
      app: urls.app.host,
      api: urls.api.host,
      shortLink: urls.shortLink.host,
    },
    ownHostnames: [
      ...new Set([
        urls.site.hostname,
        `www.${urls.site.hostname}`,
        urls.app.hostname,
        urls.api.hostname,
        urls.shortLink.hostname,
      ]),
    ],
    preferenceCookieDomain: cookieDomain.value,
    mail: {
      provider: env.MAIL_PROVIDER,
      fromAddress: env.MAIL_FROM_ADDRESS,
      fromName: env.MAIL_FROM_NAME,
      abuseReportAddress: env.ABUSE_REPORT_EMAIL,
    },
    links: {
      blockedDomains: env.LINK_BLOCKED_DOMAINS,
    },
  });
}

function requireHttpsInProduction(
  environment: NodeEnvironment,
  urls: Readonly<Record<string, URL>>,
): string[] {
  if (environment !== 'production') {
    return [];
  }
  return Object.entries(urls)
    .filter(([, url]) => url.protocol !== 'https:')
    .map(([name]) => `${name} origin: must use https in production`);
}

function requireRealMailInProduction(
  environment: NodeEnvironment,
  provider: SiteEnv['MAIL_PROVIDER'],
): string[] {
  return environment === 'production' && provider === 'file'
    ? ['MAIL_PROVIDER: "file" only writes mails to disk and is not allowed in production']
    : [];
}

function requireDistinctHosts(urls: Readonly<Record<keyof Origins, URL>>): string[] {
  const hosts = Object.values(urls).map((url) => url.host);
  return new Set(hosts).size === hosts.length
    ? []
    : ['SITE_ORIGIN, APP_ORIGIN, API_ORIGIN and SHORT_LINK_ORIGIN must use different hosts'];
}

/**
 * `*.localhost` names all resolve to this machine, so local origins are told apart only by
 * their ports. Two of them on one port would reach the same server, e.g. short links answered
 * by the web app's dev server with its 404 page.
 */
function requireDistinctLocalPorts(urls: Readonly<Record<keyof Origins, URL>>): string[] {
  const ports = Object.values(urls)
    .filter((url) => url.hostname === 'localhost' || url.hostname.endsWith('.localhost'))
    .map((url) => url.port || (url.protocol === 'https:' ? '443' : '80'));
  return new Set(ports).size === ports.length
    ? []
    : [
        'SITE_ORIGIN, APP_ORIGIN, API_ORIGIN and SHORT_LINK_ORIGIN: local origins (localhost, *.localhost) must use different ports',
      ];
}

/**
 * Preference cookies are shared through the parent domain, which must be the site's host:
 * `app.example.com` under `example.com` yields `example.com`. Ports do not isolate cookies,
 * so only host names are compared.
 */
function derivePreferenceCookieDomain(
  site: URL,
  app: URL,
): { value: string | undefined; issue?: string } {
  if (app.hostname === site.hostname) {
    return { value: undefined };
  }
  if (app.hostname.endsWith(`.${site.hostname}`)) {
    return { value: site.hostname };
  }
  return {
    value: undefined,
    issue: 'APP_ORIGIN: must be a subdomain of SITE_ORIGIN so that preferences can be shared',
  };
}

function deepFreeze<T extends object>(value: T): T {
  for (const nested of Object.values(value)) {
    if (typeof nested === 'object' && nested !== null) {
      deepFreeze(nested);
    }
  }
  return Object.freeze(value);
}

/** The product and parent brand in lower case: no one may take them as username or alias. */
export function brandNames(brand: SiteConfig['brand']): ReadonlySet<string> {
  return new Set([brand.name, brand.parentName].map((name) => name.toLowerCase()));
}
