import { loadListenConfig } from '@kandlink/server';
import { loadSiteConfig } from '@kandlink/site-config';

import type { ListenConfig } from '@kandlink/server';
import type { EnvSource } from '@kandlink/site-config';

export type ServerConfig = ListenConfig;

/**
 * Production listens on `HOST:PORT` (inside the container, behind the reverse proxy).
 * Development listens directly on `APP_ORIGIN`, which must be a local address, so that
 * cookies and origins behave exactly as in production.
 */
export function loadServerConfig(
  source: EnvSource,
  { development }: { readonly development: boolean },
): ServerConfig {
  return loadListenConfig(source, {
    origin: loadSiteConfig(source).origins.app,
    originVariable: 'APP_ORIGIN',
    development,
  });
}
