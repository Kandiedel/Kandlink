import { createValkeyClient, loadValkeyUrl } from '@kandlink/rate-limit';

import type { Logger } from '@kandlink/logger';
import type { ValkeyClient } from '@kandlink/rate-limit';
import type { EnvSource } from '@kandlink/site-config';

/** While Valkey is down, every request would report it; once a minute is enough. */
const warningIntervalMs = 60_000;

/**
 * Connects to Valkey (`VALKEY_URL`) in the background. The server starts and serves
 * requests even while Valkey is unreachable; every user of the client decides what that
 * means for it (rate limits, the link cache).
 */
export function connectValkey(env: EnvSource, logger: Pick<Logger, 'warn'>): ValkeyClient {
  const warn = throttled(warningIntervalMs);
  const client = createValkeyClient(loadValkeyUrl(env), {
    onError: (error) => {
      warn(() => {
        logger.warn({ err: error }, 'Valkey connection error');
      });
    },
  });
  client.connect().catch((error: unknown) => {
    logger.warn({ err: error }, 'Valkey is not reachable yet; retrying in the background');
  });
  return client;
}

/** Runs `log` at most once per `intervalMs`; calls in between are dropped. */
export function throttled(intervalMs: number): (log: () => void) => void {
  let last = Number.NEGATIVE_INFINITY;
  return (log) => {
    const now = performance.now();
    if (now - last >= intervalMs) {
      last = now;
      log();
    }
  };
}
