import { createHmac } from 'node:crypto';

import { estimatedCount, retryAfterMs, windowPosition } from './sliding-window.ts';

export interface RateLimitRule {
  /** Part of the storage key, e.g. `login-ip`. Lowercase letters, digits and dashes. */
  readonly name: string;
  /** Requests allowed per sliding window. */
  readonly limit: number;
  readonly windowSeconds: number;
  /**
   * Behaviour while Valkey cannot answer. `allow` keeps the endpoint usable without limits
   * (pages, preferences); `deny` refuses requests to endpoints that must never run
   * unprotected (login, sign-up, password reset).
   */
  readonly whenUnavailable: 'allow' | 'deny';
}

export type RateLimitDecision =
  | {
      readonly allowed: true;
      /** Requests left in the window; `null` when Valkey could not be asked. */
      readonly remaining: number | null;
    }
  | {
      readonly allowed: false;
      readonly reason: 'limited' | 'unavailable';
      /** For the `Retry-After` header; at least 1. */
      readonly retryAfterSeconds: number;
    };

export interface RateLimiter {
  /** Counts a request for `subject` (e.g. a client address) and decides whether it may pass. */
  check(rule: RateLimitRule, subject: string): Promise<RateLimitDecision>;
}

/**
 * For limits on failures, such as wrong API keys: `peek` decides before the attempt
 * whether one more would fit, without counting it, and `check` counts the failure after.
 * Successful attempts are never counted.
 */
export interface RateLimitPeek {
  peek(rule: RateLimitRule, subject: string): Promise<RateLimitDecision>;
}

/** Runs a Lua script atomically in Valkey (`EVAL`). */
export type ScriptRunner = (
  script: string,
  keys: readonly string[],
  args: readonly string[],
) => Promise<unknown>;

export interface RateLimiterOptions {
  readonly runScript: ScriptRunner;
  /** Called when Valkey could not be asked; the rule's `whenUnavailable` decides. */
  readonly onUnavailable: (error: unknown, rule: RateLimitRule) => void;
  /** Separates the keys of different apps sharing one Valkey, e.g. `web`. */
  readonly keyPrefix: string;
  /**
   * HMAC key for the subjects in storage keys (`RATE_LIMIT_KEY_SECRET`). At least
   * `minimumKeySecretLength` characters.
   */
  readonly keySecret: string;
  readonly now?: () => number;
}

/** Retry time sent while Valkey is unavailable for a rule that denies. */
const unavailableRetrySeconds = 30;

const ruleNamePattern = /^[a-z][a-z0-9-]{0,39}$/;

export const minimumKeySecretLength = 32;

/**
 * Checks and counts in one atomic step: a request that does not fit is not counted, so
 * a client that keeps retrying while limited does not extend its own block.
 */
const slidingWindowScript = `
local limit = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local elapsed = tonumber(ARGV[3])
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
local previous = tonumber(redis.call('GET', KEYS[2]) or '0')
if previous * (window - elapsed) / window + current + 1 > limit then
  return {0, current, previous}
end
current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], window * 2)
end
return {1, current, previous}
`;

/** Like `slidingWindowScript`, without counting. */
const peekScript = `
local limit = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local elapsed = tonumber(ARGV[3])
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
local previous = tonumber(redis.call('GET', KEYS[2]) or '0')
if previous * (window - elapsed) / window + current + 1 > limit then
  return {0, current, previous}
end
return {1, current, previous}
`;

/** Validates a rule once, where it is defined, so a typo fails at startup. */
export function defineRateLimitRule(rule: RateLimitRule): RateLimitRule {
  if (!ruleNamePattern.test(rule.name)) {
    throw new TypeError(`Invalid rate limit rule name: ${rule.name}`);
  }
  if (!Number.isInteger(rule.limit) || rule.limit < 1) {
    throw new TypeError(`Rate limit rule ${rule.name}: limit must be a positive integer`);
  }
  if (!Number.isInteger(rule.windowSeconds) || rule.windowSeconds < 1) {
    throw new TypeError(`Rate limit rule ${rule.name}: windowSeconds must be a positive integer`);
  }
  return Object.freeze({ ...rule });
}

export function createRateLimiter({
  runScript,
  onUnavailable,
  keyPrefix,
  keySecret,
  now = Date.now,
}: RateLimiterOptions): RateLimiter & RateLimitPeek {
  if (keySecret.length < minimumKeySecretLength) {
    throw new TypeError(
      `Rate limit key secret must be at least ${String(minimumKeySecretLength)} characters`,
    );
  }
  async function decide(
    script: string,
    rule: RateLimitRule,
    subject: string,
  ): Promise<RateLimitDecision> {
    const windowMs = rule.windowSeconds * 1000;
    const { index, elapsedMs } = windowPosition(now(), windowMs);
    const base = `${keyPrefix}:rl:${rule.name}:${hashSubject(keySecret, subject)}`;
    let reply: unknown;
    try {
      reply = await runScript(
        script,
        [`${base}:${String(index)}`, `${base}:${String(index - 1)}`],
        [String(rule.limit), String(windowMs), String(elapsedMs)],
      );
    } catch (error) {
      return unavailable(rule, error, onUnavailable);
    }
    if (!isScriptReply(reply)) {
      return unavailable(rule, new TypeError('Unexpected rate limit script reply'), onUnavailable);
    }
    const [allowed, current, previous] = reply;
    const counts = { limit: rule.limit, windowMs, elapsedMs, previous, current };
    if (allowed === 1) {
      return {
        allowed: true,
        remaining: Math.max(0, Math.floor(rule.limit - estimatedCount(counts))),
      };
    }
    return {
      allowed: false,
      reason: 'limited',
      retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs(counts) / 1000)),
    };
  }

  return {
    check: (rule, subject) => decide(slidingWindowScript, rule, subject),
    peek: (rule, subject) => decide(peekScript, rule, subject),
  };
}

function unavailable(
  rule: RateLimitRule,
  error: unknown,
  onUnavailable: RateLimiterOptions['onUnavailable'],
): RateLimitDecision {
  onUnavailable(error, rule);
  return rule.whenUnavailable === 'allow'
    ? { allowed: true, remaining: null }
    : { allowed: false, reason: 'unavailable', retryAfterSeconds: unavailableRetrySeconds };
}

/**
 * Subjects such as IP addresses are stored only as a keyed hash (HMAC-SHA256), so Valkey
 * holds no plain addresses or account identifiers. A plain hash would not be enough: all
 * 2^32 IPv4 addresses can be hashed in seconds. Without the key, the hashes cannot be
 * mapped back. 22 base64url characters keep 132 bits, far beyond any collision risk. The
 * keys expire after two windows anyway.
 */
function hashSubject(keySecret: string, subject: string): string {
  return createHmac('sha256', keySecret).update(subject).digest('base64url').slice(0, 22);
}

function isScriptReply(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((entry) => typeof entry === 'number' && Number.isInteger(entry))
  );
}
