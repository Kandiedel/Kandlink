import { parseEnv } from '@kandlink/site-config';
import { z } from 'zod';

import type { EnvSource } from '@kandlink/site-config';

const port = z.coerce.number({ error: 'must be a port number' }).int().min(1).max(65_535);

const listenEnvSchema = z.object({
  PORT: port.default(3000),
  HOST: z.string().trim().min(1).default('0.0.0.0'),
  TRUST_PROXY_HOPS: z.coerce
    .number({ error: 'must be a number' })
    .int()
    .min(0, 'must be 0 or more')
    .max(5, 'must be 5 or less')
    .default(0),
});

export interface ListenConfig {
  readonly host: string;
  readonly port: number;
  /** The public origin of the server, the address visitors use. */
  readonly origin: string;
  /** Reverse proxies in front of the server that append to `X-Forwarded-For`. */
  readonly trustedHops: number;
}

export interface ListenOptions {
  /** The server's public origin from the site configuration. */
  readonly origin: string;
  /** Its variable name, for error messages, e.g. `APP_ORIGIN`. */
  readonly originVariable: string;
  readonly development: boolean;
}

/**
 * Production listens on `HOST:PORT` (inside the container, behind the reverse proxy).
 * Development listens directly on the public origin, which must be a local address, so that
 * cookies and origins behave exactly as in production.
 */
export function loadListenConfig(
  source: EnvSource,
  { origin, originVariable, development }: ListenOptions,
): ListenConfig {
  const env = parseEnv(listenEnvSchema, source);
  const listen = development
    ? localListenAddress(origin, originVariable)
    : { host: env.HOST, port: env.PORT };
  return { ...listen, origin, trustedHops: env.TRUST_PROXY_HOPS };
}

function localListenAddress(origin: string, variable: string): { host: string; port: number } {
  const { hostname, port: originPort } = new URL(origin);
  if (hostname !== 'localhost' && !hostname.endsWith('.localhost')) {
    throw new Error(
      `${variable} must use localhost or a *.localhost subdomain for local development (README), got ${hostname}`,
    );
  }
  if (originPort === '') {
    throw new Error(`${variable} must include a port for local development, e.g. :5173`);
  }
  return { host: 'localhost', port: Number(originPort) };
}
