import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createValkeyClient } from '../src/client.ts';
import { createRateLimiter, defineRateLimitRule } from '../src/limiter.ts';
import { startTestValkey } from '../src/testing.ts';
import { valkeyScriptRunner } from '../src/valkey.ts';

import type { ValkeyClient } from '../src/client.ts';
import type { RateLimitRule } from '../src/limiter.ts';
import type { TestValkey } from '../src/testing.ts';

let valkey: TestValkey;
let client: ValkeyClient;
let clock = 0;

beforeAll(async () => {
  valkey = await startTestValkey();
  client = createValkeyClient(valkey.url, { onError: () => undefined });
  await client.connect();
});

afterAll(async () => {
  client.destroy();
  await valkey.stop();
});

let ruleCount = 0;
/** A fresh rule per test, so counts never leak between tests. */
function freshRule(overrides: Partial<RateLimitRule> = {}): RateLimitRule {
  ruleCount += 1;
  return defineRateLimitRule({
    name: `rule-${String(ruleCount)}`,
    limit: 3,
    windowSeconds: 60,
    whenUnavailable: 'allow',
    ...overrides,
  });
}

const testKeySecret = 'integration-test-rate-limit-key-0123456789';

function limiter() {
  return createRateLimiter({
    runScript: valkeyScriptRunner(client),
    onUnavailable: () => undefined,
    keyPrefix: 'test',
    keySecret: testKeySecret,
    now: () => clock,
  });
}

describe('rate limiting with Valkey', () => {
  it('peeks without counting, so only checked failures fill the window', async () => {
    clock = 2_000_000 * 60_000;
    const rule = freshRule({ limit: 2 });
    const subject = '198.51.100.4';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await limiter().peek(rule, subject)).allowed).toBe(true);
    }
    await limiter().check(rule, subject);
    expect(await limiter().peek(rule, subject)).toEqual({ allowed: true, remaining: 1 });
    await limiter().check(rule, subject);
    expect(await limiter().peek(rule, subject)).toMatchObject({
      allowed: false,
      reason: 'limited',
    });
    expect((await limiter().peek(rule, '198.51.100.5')).allowed).toBe(true);
  });

  it('allows up to the limit, then refuses with a retry time', async () => {
    clock = 1_000_000 * 60_000;
    const rule = freshRule();
    const results = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      results.push(await limiter().check(rule, '203.0.113.7'));
    }
    expect(results.map((result) => result.allowed)).toEqual([true, true, true, false, false]);
    // At the start of a window: 60 s until the next one, then another 20 s until the three
    // requests have faded out enough for one more.
    expect(results[3]).toEqual({ allowed: false, reason: 'limited', retryAfterSeconds: 80 });
  });

  it('counts each subject separately', async () => {
    const rule = freshRule({ limit: 1 });
    expect((await limiter().check(rule, 'a')).allowed).toBe(true);
    expect((await limiter().check(rule, 'b')).allowed).toBe(true);
    expect((await limiter().check(rule, 'a')).allowed).toBe(false);
  });

  it('slides: requests of the previous window fade out over the current one', async () => {
    const rule = freshRule({ limit: 4 });
    clock = 2_000_000 * 60_000;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await limiter().check(rule, 'a');
    }
    clock += 60_000; // next window starts: the 4 old requests still count fully
    expect((await limiter().check(rule, 'a')).allowed).toBe(false);
    clock += 15_000; // three quarters overlap: 3 old requests count, one fits
    expect((await limiter().check(rule, 'a')).allowed).toBe(true);
    expect((await limiter().check(rule, 'a')).allowed).toBe(false);
  });

  it('does not count refused requests', async () => {
    const rule = freshRule({ limit: 2 });
    clock = 3_000_000 * 60_000;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await limiter().check(rule, 'a');
    }
    clock += 120_000; // two windows later everything has faded out
    expect(await limiter().check(rule, 'a')).toEqual({ allowed: true, remaining: 1 });
  });

  it('is atomic under concurrent requests', async () => {
    const rule = freshRule({ limit: 10 });
    clock = 4_000_000 * 60_000;
    const results = await Promise.all(Array.from({ length: 50 }, () => limiter().check(rule, 'a')));
    expect(results.filter((result) => result.allowed)).toHaveLength(10);
  });

  it('lets its keys expire after two windows', async () => {
    const rule = freshRule({ windowSeconds: 30 });
    clock = 5_000_000 * 60_000;
    await limiter().check(rule, 'a');
    const keys = await client.keys(`test:rl:${rule.name}:*`);
    expect(keys).toHaveLength(1);
    const ttl = await client.pTTL(keys[0] ?? '');
    expect(ttl).toBeGreaterThan(55_000);
    expect(ttl).toBeLessThanOrEqual(60_000);
  });
});

describe('when Valkey is unavailable', () => {
  it('answers at once and follows each rule', async () => {
    const onError = vi.fn();
    // Nothing listens on this port: the connection fails and keeps retrying.
    const offline = createValkeyClient('redis://127.0.0.1:1', { onError });
    offline.connect().catch(() => undefined);
    const onUnavailable = vi.fn();
    const offlineLimiter = createRateLimiter({
      runScript: valkeyScriptRunner(offline),
      onUnavailable,
      keyPrefix: 'test',
      keySecret: testKeySecret,
    });
    const started = performance.now();
    const lenient = await offlineLimiter.check(freshRule({ whenUnavailable: 'allow' }), 'a');
    const strict = await offlineLimiter.check(freshRule({ whenUnavailable: 'deny' }), 'a');
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(lenient).toEqual({ allowed: true, remaining: null });
    expect(strict).toEqual({ allowed: false, reason: 'unavailable', retryAfterSeconds: 30 });
    expect(onUnavailable).toHaveBeenCalledTimes(2);
    offline.destroy();
  });
});
