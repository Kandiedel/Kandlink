import { loadRedirectDatabaseUrl } from '@kandlink/db';
import { logLevelSchema } from '@kandlink/logger';
import { loadRateLimitKeySecret } from '@kandlink/rate-limit';
import { loadListenConfig } from '@kandlink/server';
import { loadSiteConfig, parseEnv } from '@kandlink/site-config';
import { z } from 'zod';

import type { LogLevel } from '@kandlink/logger';
import type { ListenConfig } from '@kandlink/server';
import type { EnvSource, SiteConfig } from '@kandlink/site-config';

export interface RedirectConfig {
  readonly site: SiteConfig;
  readonly listen: ListenConfig;
  readonly databaseUrl: string;
  readonly rateLimitKeySecret: string;
  readonly logLevel: LogLevel;
  /** The country database (MaxMind DB format); `null` leaves the country of clicks empty. */
  readonly countryDatabasePath: string | null;
}

const countryDatabaseEnvSchema = z.object({
  GEOIP_DATABASE_PATH: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === undefined || value === '' ? null : value)),
});

/** `GEOIP_DATABASE_PATH`: optional; unset or empty turns the country lookup off. */
export function loadCountryDatabasePath(source: EnvSource): string | null {
  return parseEnv(countryDatabaseEnvSchema, source).GEOIP_DATABASE_PATH;
}

/**
 * Everything the service needs, validated at once: an invalid environment stops it before
 * it listens. `VALKEY_URL` is read when connecting.
 */
export function loadRedirectConfig(
  source: EnvSource,
  { development }: { readonly development: boolean },
): RedirectConfig {
  const site = loadSiteConfig(source);
  return {
    site,
    listen: loadListenConfig(source, {
      origin: site.origins.shortLink,
      originVariable: 'SHORT_LINK_ORIGIN',
      development,
    }),
    databaseUrl: loadRedirectDatabaseUrl(source),
    rateLimitKeySecret: loadRateLimitKeySecret(source, site.environment),
    logLevel: parseEnv(z.object({ LOG_LEVEL: logLevelSchema.default('info') }), source).LOG_LEVEL,
    countryDatabasePath: loadCountryDatabasePath(source),
  };
}
