import {
  createRateLimiter,
  createValkeyClient,
  loadRateLimitKeySecret,
  loadValkeyUrl,
  valkeyScriptRunner,
} from '@kandlink/rate-limit';

import type { RateLimiter, ValkeyClient } from '@kandlink/rate-limit';
import type { EnvSource, NodeEnvironment } from '@kandlink/site-config';
import type { Logger } from '@kandlink/logger';

/** While Valkey is down, every request would report it; once a minute is enough. */
const warningIntervalMs = 60_000;

export interface AppRateLimiter {
  readonly limiter: RateLimiter;
  readonly client: ValkeyClient;
}

/**
 * Connects to Valkey (`VALKEY_URL`) in the background. The app starts and serves requests
 * even while Valkey is unreachable; each rate limit rule decides what that means for it.
 * Client addresses are stored only as HMACs under `RATE_LIMIT_KEY_SECRET`.
 */
export function createAppRateLimiter(
  env: EnvSource,
  environment: NodeEnvironment,
  logger: Pick<Logger, 'warn'>,
): AppRateLimiter {
  const keySecret = loadRateLimitKeySecret(env, environment);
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
  const limiter = createRateLimiter({
    runScript: valkeyScriptRunner(client),
    keyPrefix: 'web',
    keySecret,
    onUnavailable: (error, rule) => {
      warn(() => {
        logger.warn(
          { err: error, rule: rule.name, whenUnavailable: rule.whenUnavailable },
          'Rate limits cannot be checked: Valkey is unavailable',
        );
      });
    },
  });
  return { limiter, client };
}

function throttled(intervalMs: number): (log: () => void) => void {
  let last = Number.NEGATIVE_INFINITY;
  return (log) => {
    const now = performance.now();
    if (now - last >= intervalMs) {
      last = now;
      log();
    }
  };
}
