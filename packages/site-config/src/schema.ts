import { z } from 'zod';

import { requiredString } from './env.ts';

export const nodeEnvironments = ['development', 'test', 'production'] as const;
/**
 * `resend` sends through Resend. `file` writes each mail to a local directory instead, for
 * development and tests; production refuses it.
 */
export const mailProviders = ['resend', 'file'] as const;

/**
 * An origin such as `https://app.example.com`: scheme, host and optional port only.
 * Plain `http` is accepted outside production so that local development works.
 */
const origin = requiredString.pipe(
  z
    .url({ protocol: /^https?$/, error: 'must be an absolute http(s) URL' })
    .transform((value, context) => {
      const url = new URL(value);
      const hasOnlyOrigin =
        url.pathname === '/' &&
        url.search === '' &&
        url.hash === '' &&
        url.username === '' &&
        url.password === '' &&
        !/[?#]/.test(value);
      if (!hasOnlyOrigin) {
        context.addIssue({
          code: 'custom',
          message: 'must be an origin without path, query, fragment or credentials',
        });
        return z.NEVER;
      }
      return url;
    }),
);

/** A DNS host name such as `example.com`: letters, digits and hyphens, at least two labels. */
const hostnamePattern =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/**
 * A comma-separated list of host names, e.g. `bad.example, evil.example`. Each entry also
 * covers its subdomains. Empty or unset means no entries. Internationalized names are
 * given in their ASCII (punycode) form, as browsers send them.
 */
const hostnameList = z
  .string()
  .optional()
  .transform((value, context) => {
    const entries = (value ?? '')
      .split(',')
      .map((entry) => entry.trim().toLowerCase().replace(/\.$/, ''))
      .filter((entry) => entry !== '');
    const invalid = entries.filter((entry) => !hostnamePattern.test(entry));
    if (invalid.length > 0) {
      // The count only: the entries are not secret, but error messages never echo values.
      context.addIssue({
        code: 'custom',
        message: `must be a comma-separated list of host names (${String(invalid.length)} invalid)`,
      });
      return z.NEVER;
    }
    return [...new Set(entries)];
  });

/** The raw environment variables read by `loadSiteConfig`. */
export const siteEnvSchema = z.object({
  NODE_ENV: z.enum(nodeEnvironments, { error: `must be one of: ${nodeEnvironments.join(', ')}` }),

  BRAND_NAME: requiredString,
  BRAND_PARENT_NAME: requiredString,
  BRAND_PARENT_URL: origin,
  /** Starts every API key, so keys are recognizable (e.g. by secret scanners). */
  BRAND_API_KEY_PREFIX: z
    .string({ error: 'is required' })
    .regex(/^[a-z]{2,8}$/, { error: 'must be 2 to 8 lower-case letters' }),

  SITE_ORIGIN: origin,
  APP_ORIGIN: origin,
  API_ORIGIN: origin,
  SHORT_LINK_ORIGIN: origin,

  MAIL_PROVIDER: z.enum(mailProviders, { error: `must be one of: ${mailProviders.join(', ')}` }),
  MAIL_FROM_ADDRESS: requiredString.pipe(z.email({ error: 'must be an email address' })),
  MAIL_FROM_NAME: requiredString,
  /** Optional: where a short notice about every new abuse report goes. Empty means none. */
  ABUSE_REPORT_EMAIL: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === undefined || value === '' ? null : value))
    .pipe(z.email({ error: 'must be an email address' }).nullable()),

  LINK_BLOCKED_DOMAINS: hostnameList,
});

export type SiteEnv = z.output<typeof siteEnvSchema>;
