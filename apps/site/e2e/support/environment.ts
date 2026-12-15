// The fixed side of the website's end-to-end environment, shared by the Playwright config,
// the global setup and the tests. The website needs no database and no secrets.

/** Where the website listens during the run; the web app's tests use 5190 to 5193. */
export const e2ePort = 5195;

/**
 * A `*.localhost` host, like local development: browsers resolve it to the loopback
 * address, and the web app's origin is a subdomain of it, as in production.
 */
export const siteOrigin = `http://e2e.localhost:${String(e2ePort)}`;

export const appOrigin = `http://app.e2e.localhost:${String(e2ePort + 1)}`;

export const brandName = 'Testbrand';

/** Configuration of the website server. */
export const siteEnvironment = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'warn',
  BRAND_NAME: brandName,
  BRAND_PARENT_NAME: 'Parent',
  BRAND_PARENT_URL: 'http://parent.e2e.localhost',
  BRAND_API_KEY_PREFIX: 'tb',
  SITE_ORIGIN: siteOrigin,
  APP_ORIGIN: appOrigin,
  API_ORIGIN: `http://api.e2e.localhost:${String(e2ePort + 2)}`,
  SHORT_LINK_ORIGIN: `http://short.localhost:${String(e2ePort + 3)}`,
  MAIL_PROVIDER: 'file',
  MAIL_FROM_ADDRESS: 'no-reply@mail.e2e.localhost',
  MAIL_FROM_NAME: brandName,
  HOST: '127.0.0.1',
  PORT: String(e2ePort),
} as const;
