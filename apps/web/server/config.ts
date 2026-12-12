import { loadSiteConfig, parseEnv } from '@kandlink/site-config';
import { z } from 'zod';

import type { EnvSource } from '@kandlink/site-config';

const port = z.coerce.number({ error: 'must be a port number' }).int().min(1).max(65_535);

const serverEnvSchema = z.object({
  PORT: port.default(3000),
  HOST: z.string().trim().min(1).default('0.0.0.0'),
  TRUST_PROXY_HOPS: z.coerce
    .number({ error: 'must be a number' })
    .int()
    .min(0, 'must be 0 or more')
    .max(5, 'must be 5 or less')
    .default(0),
});

export interface ServerConfig {
  readonly host: string;
  readonly port: number;
  /** `APP_ORIGIN`, the address visitors use. */
  readonly origin: string;
  readonly trustedHops: number;
}

/**
 * Production listens on `HOST:PORT` (inside the container, behind the reverse proxy).
 * Development listens directly on `APP_ORIGIN`, which must be a local address, so that
 * cookies and origins behave exactly as in production.
 */
export function loadServerConfig(
  source: EnvSource,
  { development }: { readonly development: boolean },
): ServerConfig {
  const origin = loadSiteConfig(source).origins.app;
  const env = parseEnv(serverEnvSchema, source);
  const listen = development ? localListenAddress(origin) : { host: env.HOST, port: env.PORT };
  return { ...listen, origin, trustedHops: env.TRUST_PROXY_HOPS };
}

function localListenAddress(origin: string): { host: string; port: number } {
  const { hostname, port: originPort } = new URL(origin);
  if (hostname !== 'localhost' && !hostname.endsWith('.localhost')) {
    throw new Error(
      `APP_ORIGIN must use localhost or a *.localhost subdomain for local development (README, "Web app"), got ${hostname}`,
    );
  }
  if (originPort === '') {
    throw new Error('APP_ORIGIN must include a port for local development, e.g. :5173');
  }
  return { host: 'localhost', port: Number(originPort) };
}
