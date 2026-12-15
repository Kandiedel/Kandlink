import { loadListenConfig } from '@kandlink/server';
import { loadSiteConfig } from '@kandlink/site-config';

import type { ListenConfig } from '@kandlink/server';
import type { EnvSource } from '@kandlink/site-config';

/**
 * Production listens on `HOST:PORT` (inside the container, behind the reverse proxy).
 * Development listens directly on `SITE_ORIGIN`, which must be a local address, so that
 * cookies and origins behave exactly as in production.
 */
export function loadServerConfig(
  source: EnvSource,
  { development }: { readonly development: boolean },
): ListenConfig {
  return loadListenConfig(source, {
    origin: loadSiteConfig(source).origins.site,
    originVariable: 'SITE_ORIGIN',
    development,
  });
}
