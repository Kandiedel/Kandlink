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

/** The raw environment variables read by `loadSiteConfig`. */
export const siteEnvSchema = z.object({
  NODE_ENV: z.enum(nodeEnvironments, { error: `must be one of: ${nodeEnvironments.join(', ')}` }),

  BRAND_NAME: requiredString,
  BRAND_PARENT_NAME: requiredString,
  BRAND_PARENT_URL: origin,

  SITE_ORIGIN: origin,
  APP_ORIGIN: origin,
  API_ORIGIN: origin,
  SHORT_LINK_ORIGIN: origin,

  MAIL_PROVIDER: z.enum(mailProviders, { error: `must be one of: ${mailProviders.join(', ')}` }),
  MAIL_FROM_ADDRESS: requiredString.pipe(z.email({ error: 'must be an email address' })),
  MAIL_FROM_NAME: requiredString,
});

export type SiteEnv = z.output<typeof siteEnvSchema>;
