import { InvalidEnvironmentError, parseEnv, requiredString } from '@kandlink/site-config';
import { z } from 'zod';

import { minimumKeySecretLength } from './limiter.ts';

import type { EnvSource, NodeEnvironment } from '@kandlink/site-config';

const valkeyEnvSchema = z.object({
  VALKEY_URL: requiredString.pipe(
    z.url({ protocol: /^rediss?$/, error: 'must be a redis:// or rediss:// connection URL' }),
  ),
});

const keySecretEnvSchema = z.object({
  RATE_LIMIT_KEY_SECRET: requiredString.pipe(
    z
      .string()
      .min(
        minimumKeySecretLength,
        `must be at least ${String(minimumKeySecretLength)} characters (openssl rand -base64 32)`,
      ),
  ),
});

/** Connection URL of Valkey, including the password. Validated at startup. */
export function loadValkeyUrl(source: EnvSource): string {
  return parseEnv(valkeyEnvSchema, source).VALKEY_URL;
}

/**
 * Reads the key that pseudonymizes rate limit subjects (client addresses). Production refuses
 * the `change-me` placeholder of `.env.example`: with a known key, the stored hashes of IPv4
 * addresses could be reversed by trying all addresses.
 */
export function loadRateLimitKeySecret(source: EnvSource, environment: NodeEnvironment): string {
  const secret = parseEnv(keySecretEnvSchema, source).RATE_LIMIT_KEY_SECRET;
  if (environment === 'production' && secret.startsWith('change-me')) {
    throw new InvalidEnvironmentError(['RATE_LIMIT_KEY_SECRET: must not be the placeholder value']);
  }
  return secret;
}
