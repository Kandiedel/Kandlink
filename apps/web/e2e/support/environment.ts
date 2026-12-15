// The fixed public side of the end-to-end environment, shared by the Playwright config, the
// global setup and the tests. Everything secret is generated per run in global-setup.ts.
import { fileURLToPath } from 'node:url';

/** Where the app server listens during the run. Browsers reach it through `appOrigin`. */
export const e2ePort = 5190;

/**
 * A `*.localhost` subdomain, like local development: browsers resolve it to the loopback
 * address, and the preference cookies are shared with the site origin as in production.
 */
export const appOrigin = `http://app.e2e.localhost:${String(e2ePort)}`;

export const brandName = 'Testbrand';

/** Where the server writes its mails (`MAIL_PROVIDER=file`); emptied before every run. */
export const mailDirectory = fileURLToPath(new URL('../.mail/', import.meta.url));

/** Gets a notice about every stored abuse report (`ABUSE_REPORT_EMAIL`). */
export const abuseReportAddress = 'abuse@e2e.localhost';

/** Where the global setup leaves the database of the run for the test workers. */
export const e2eDatabaseUrlVariable = 'KANDLINK_E2E_DATABASE_URL';

/** Configuration of the app server, apart from the generated secrets and service URLs. */
export const appEnvironment = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'warn',
  BRAND_NAME: brandName,
  BRAND_PARENT_NAME: 'Parent',
  BRAND_PARENT_URL: 'http://parent.e2e.localhost',
  BRAND_API_KEY_PREFIX: 'tb',
  SITE_ORIGIN: `http://e2e.localhost:${String(e2ePort + 1)}`,
  APP_ORIGIN: appOrigin,
  API_ORIGIN: `http://api.e2e.localhost:${String(e2ePort + 2)}`,
  SHORT_LINK_ORIGIN: `http://short.localhost:${String(e2ePort + 3)}`,
  MAIL_PROVIDER: 'file',
  MAIL_FILE_DIRECTORY: mailDirectory,
  MAIL_FROM_ADDRESS: 'no-reply@mail.e2e.localhost',
  MAIL_FROM_NAME: brandName,
  ABUSE_REPORT_EMAIL: abuseReportAddress,
  HOST: '127.0.0.1',
  PORT: String(e2ePort),
  // The tests act like visitors behind the production reverse proxy: every test sends its
  // own X-Forwarded-For address (see fixtures.ts), so the per-address rate limits stay
  // fully active without one test using up the allowance of the next.
  TRUST_PROXY_HOPS: '1',
  // Have I Been Pwned is an outside service; tests must not depend on it. The check
  // itself is covered by unit tests.
  PASSWORD_BREACH_CHECK: 'off',
} as const;
