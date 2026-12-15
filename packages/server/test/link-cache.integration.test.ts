import { createValkeyClient } from '@kandlink/rate-limit';
import { startTestValkey } from '@kandlink/rate-limit/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createValkeyLinkCache,
  linkCacheKey,
  linkCacheSeconds,
  missingLinkCacheSeconds,
} from '../src/index.ts';

import type { ValkeyClient } from '@kandlink/rate-limit';
import type { TestValkey } from '@kandlink/rate-limit/testing';

let valkey: TestValkey;
let client: ValkeyClient;

beforeAll(async () => {
  valkey = await startTestValkey();
  client = createValkeyClient(valkey.url, { onError: () => undefined });
  await client.connect();
});

afterAll(async () => {
  client.destroy();
  await valkey.stop();
});

const target = {
  id: '00000000-0000-4000-8000-000000000001',
  targetUrl: 'https://example.com/page',
  status: 'active',
  expiresAt: new Date(Date.UTC(2030, 0, 1)),
  blockedAt: null,
} as const;

describe('Valkey link cache', () => {
  it('keeps when a link was blocked', async () => {
    const cache = createValkeyLinkCache(client);
    const blockedAt = new Date(Date.UTC(2026, 11, 15));
    await cache.set('blocked', { ...target, blockedAt });
    expect(await cache.get('blocked')).toEqual({ ...target, blockedAt });
  });

  it('stores and reads a link, with its expiry as a date', async () => {
    const cache = createValkeyLinkCache(client);
    await cache.set('launch', target);
    expect(await cache.get('launch')).toEqual(target);
    expect(await client.ttl(linkCacheKey('launch'))).toBeGreaterThan(linkCacheSeconds - 5);
  });

  it('tells a miss from a code remembered as unknown', async () => {
    const cache = createValkeyLinkCache(client);
    expect(await cache.get('never-seen')).toBeUndefined();
    await cache.set('unknown', null);
    expect(await cache.get('unknown')).toBeNull();
    expect(await client.ttl(linkCacheKey('unknown'))).toBeLessThanOrEqual(missingLinkCacheSeconds);
  });

  it('drops an entry on invalidation', async () => {
    const cache = createValkeyLinkCache(client);
    await cache.set('changed', { ...target, expiresAt: null });
    expect(await cache.get('changed')).toEqual({ ...target, expiresAt: null });
    await cache.invalidate('changed');
    expect(await cache.get('changed')).toBeUndefined();
  });

  it('treats entries it cannot read as misses', async () => {
    const cache = createValkeyLinkCache(client);
    for (const value of ['not json', '{"targetUrl":"https://x.example/"}', '[]']) {
      await client.set(linkCacheKey('broken'), value);
      expect(await cache.get('broken')).toBeUndefined();
    }
  });
});
