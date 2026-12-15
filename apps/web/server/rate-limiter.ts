import { linkCreationKeyPrefix, throttled } from '@kandlink/server';
import {
  createRateLimiter,
  loadRateLimitKeySecret,
  valkeyScriptRunner,
} from '@kandlink/rate-limit';

import type { Logger } from '@kandlink/logger';
import type { RateLimiter, ValkeyClient } from '@kandlink/rate-limit';
import type { EnvSource, NodeEnvironment } from '@kandlink/site-config';

/** While Valkey is down, every request would report it; once a minute is enough. */
const warningIntervalMs = 60_000;

/**
 * The web app's rate limiter on the shared Valkey connection. Each rule decides what an
 * unreachable Valkey means for it. Client addresses are stored only as HMACs under
 * `RATE_LIMIT_KEY_SECRET`.
 */
export function createAppRateLimiter(
  client: ValkeyClient,
  env: EnvSource,
  environment: NodeEnvironment,
  logger: Pick<Logger, 'warn'>,
): RateLimiter {
  const warn = throttled(warningIntervalMs);
  return createRateLimiter({
    runScript: valkeyScriptRunner(client),
    // Also the prefix of the rule shared with the API.
    keyPrefix: linkCreationKeyPrefix,
    keySecret: loadRateLimitKeySecret(env, environment),
    onUnavailable: (error, rule) => {
      warn(() => {
        logger.warn(
          { err: error, rule: rule.name, whenUnavailable: rule.whenUnavailable },
          'Rate limits cannot be checked: Valkey is unavailable',
        );
      });
    },
  });
}
