import { createHash, createHmac } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import { createRateLimiter, defineRateLimitRule } from '../src/limiter.ts';

import type { RateLimitRule, ScriptRunner } from '../src/limiter.ts';

const rule = defineRateLimitRule({
  name: 'test-rule',
  limit: 3,
  windowSeconds: 60,
  whenUnavailable: 'allow',
});
const strictRule: RateLimitRule = { ...rule, name: 'strict-rule', whenUnavailable: 'deny' };
const keySecret = 'test-rate-limit-key-with-32-chars-or-more';

function limiterWith(runScript: ScriptRunner, now = () => 90_000) {
  const onUnavailable = vi.fn();
  return {
    limiter: createRateLimiter({ runScript, onUnavailable, keyPrefix: 'web', keySecret, now }),
    onUnavailable,
  };
}

describe('defineRateLimitRule', () => {
  it('refuses invalid rules at definition time', () => {
    expect(() => defineRateLimitRule({ ...rule, name: 'Login IP' })).toThrow(TypeError);
    expect(() => defineRateLimitRule({ ...rule, limit: 0 })).toThrow(TypeError);
    expect(() => defineRateLimitRule({ ...rule, limit: 1.5 })).toThrow(TypeError);
    expect(() => defineRateLimitRule({ ...rule, windowSeconds: 0 })).toThrow(TypeError);
  });
});

describe('createRateLimiter', () => {
  it('asks Valkey with hashed keys for the current and the previous window', async () => {
    const runScript = vi.fn<ScriptRunner>().mockResolvedValue([1, 1, 0]);
    const { limiter } = limiterWith(runScript);
    await limiter.check(rule, '203.0.113.7');
    const [, keys, args] = runScript.mock.calls[0] ?? [];
    expect(keys).toHaveLength(2);
    expect(keys?.[0]).toMatch(/^web:rl:test-rule:[\w-]{22}:1$/);
    expect(keys?.[1]).toMatch(/^web:rl:test-rule:[\w-]{22}:0$/);
    expect(keys?.join()).not.toContain('203.0.113.7');
    expect(args).toEqual(['3', '60000', '30000']);
  });

  it('stores subjects only as an HMAC under the configured key', async () => {
    const keysFor = async (secret: string) => {
      const runScript = vi.fn<ScriptRunner>().mockResolvedValue([1, 1, 0]);
      const limiter = createRateLimiter({
        runScript,
        onUnavailable: () => undefined,
        keyPrefix: 'web',
        keySecret: secret,
        now: () => 90_000,
      });
      await limiter.check(rule, '203.0.113.7');
      return runScript.mock.calls[0]?.[1];
    };
    const hmac = createHmac('sha256', keySecret).update('203.0.113.7').digest('base64url');
    const plainHash = createHash('sha256').update('203.0.113.7').digest('base64url');
    const keys = await keysFor(keySecret);
    expect(keys?.[0]).toBe(`web:rl:test-rule:${hmac.slice(0, 22)}:1`);
    expect(keys?.[0]).not.toContain(plainHash.slice(0, 22));
    // Another key gives unrelated hashes, so a leaked database alone reveals nothing.
    const otherKeys = await keysFor('another-rate-limit-key-with-32-chars');
    expect(otherKeys?.[0]).not.toBe(keys?.[0]);
  });

  it('refuses a key secret that is too short', () => {
    expect(() =>
      createRateLimiter({
        runScript: () => Promise.resolve([1, 1, 0]),
        onUnavailable: () => undefined,
        keyPrefix: 'web',
        keySecret: 'too-short',
      }),
    ).toThrow(TypeError);
  });

  it('reports the remaining requests when allowed', async () => {
    const { limiter } = limiterWith(() => Promise.resolve([1, 2, 0]));
    expect(await limiter.check(rule, 'a')).toEqual({ allowed: true, remaining: 1 });
  });

  it('refuses with a retry time when the window is full', async () => {
    // Half way through a full window: 30 s until the next one, then 20 s until the three
    // requests have faded out enough for one more.
    const { limiter } = limiterWith(() => Promise.resolve([0, 3, 0]));
    expect(await limiter.check(rule, 'a')).toEqual({
      allowed: false,
      reason: 'limited',
      retryAfterSeconds: 50,
    });
  });

  it('follows the rule while Valkey is unavailable', async () => {
    const failure = new Error('connection refused');
    const { limiter, onUnavailable } = limiterWith(() => Promise.reject(failure));
    expect(await limiter.check(rule, 'a')).toEqual({ allowed: true, remaining: null });
    expect(await limiter.check(strictRule, 'a')).toEqual({
      allowed: false,
      reason: 'unavailable',
      retryAfterSeconds: 30,
    });
    expect(onUnavailable).toHaveBeenCalledWith(failure, rule);
    expect(onUnavailable).toHaveBeenCalledWith(failure, strictRule);
  });

  it('treats an unexpected reply as unavailable', async () => {
    const { limiter, onUnavailable } = limiterWith(() => Promise.resolve('OK'));
    expect(await limiter.check(strictRule, 'a')).toMatchObject({
      allowed: false,
      reason: 'unavailable',
    });
    expect(onUnavailable).toHaveBeenCalledOnce();
  });

  it('peeks with a script that reads the same keys and counts nothing', async () => {
    const runScript = vi.fn<ScriptRunner>().mockResolvedValue([0, 3, 0]);
    const { limiter } = limiterWith(runScript);
    expect(await limiter.peek(strictRule, '203.0.113.7')).toMatchObject({
      allowed: false,
      reason: 'limited',
    });
    const [script, keys] = runScript.mock.calls[0] ?? [];
    expect(script).not.toMatch(/INCR|EXPIRE|SET/);
    expect(keys?.[0]).toMatch(/^web:rl:strict-rule:[\w-]{22}:1$/);
  });

  it('peeks like it checks while Valkey is unavailable', async () => {
    const { limiter, onUnavailable } = limiterWith(() => Promise.reject(new Error('down')));
    expect(await limiter.peek(rule, 'x')).toEqual({ allowed: true, remaining: null });
    expect(await limiter.peek(strictRule, 'x')).toMatchObject({ reason: 'unavailable' });
    expect(onUnavailable).toHaveBeenCalledTimes(2);
  });
});
