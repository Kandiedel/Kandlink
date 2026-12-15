import { describe, expect, it } from 'vitest';

import { createRedirectResolver } from '../../src/index.ts';
import { InMemoryLinkCache, InMemoryLinks } from '../../src/testing.ts';

import type { Link, RedirectTargetSource } from '../../src/index.ts';

const now = new Date(Date.UTC(2026, 5, 1, 12));

function link(code: string, changes: Partial<Link> = {}): Link {
  return {
    id: `00000000-0000-4000-8000-${String(code.length).padStart(12, '0')}`,
    userId: '00000000-0000-4000-8000-000000000001',
    code,
    isAlias: true,
    targetUrl: `https://example.com/${code}`,
    title: null,
    status: 'active',
    expiresAt: null,
    blockedAt: null,
    blockReason: null,
    targetBlocked: false,
    createdAt: now,
    updatedAt: now,
    ...changes,
  };
}

function setup(...rows: Link[]) {
  const links = new InMemoryLinks();
  links.rows = rows;
  let lookups = 0;
  const source: RedirectTargetSource = {
    findByCode: (code) => {
      lookups += 1;
      return links.findByCode(code);
    },
  };
  const cache = new InMemoryLinkCache();
  const cacheErrors: unknown[] = [];
  const resolve = createRedirectResolver({
    source,
    blockedDomains: links,
    cache,
    onCacheError: (error) => {
      cacheErrors.push(error);
    },
    now: () => now,
  });
  return { resolve, links, cache, cacheErrors, lookups: () => lookups };
}

/** Lets the cache write that the resolver does not wait for finish. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('createRedirectResolver', () => {
  it('redirects active links and caches what it looked up', async () => {
    const { resolve, cache, lookups } = setup(link('launch'));
    expect(await resolve('launch')).toMatchObject({
      kind: 'redirect',
      target: { targetUrl: 'https://example.com/launch' },
    });
    await settle();
    expect(cache.entries.get('launch')).toMatchObject({ targetUrl: 'https://example.com/launch' });

    await resolve('launch');
    expect(lookups()).toBe(1);
  });

  it('remembers unknown codes, so repeated requests spare the database', async () => {
    const { resolve, cache, lookups } = setup();
    expect(await resolve('nothing')).toEqual({ kind: 'notFound' });
    await settle();
    expect(cache.entries.get('nothing')).toBeNull();
    expect(await resolve('nothing')).toEqual({ kind: 'notFound' });
    expect(lookups()).toBe(1);
  });

  it('refuses codes that cannot exist without any lookup', async () => {
    const { resolve, lookups } = setup();
    for (const code of ['', 'ab', 'UPPER-case', 'a'.repeat(51), 'with space', '../etc']) {
      expect(await resolve(code)).toEqual({ kind: 'notFound' });
    }
    expect(lookups()).toBe(0);
  });

  it('reports expired and disabled links, disabled first', async () => {
    const past = new Date(now.getTime() - 1);
    const { resolve } = setup(
      link('old', { expiresAt: past }),
      link('paused', { status: 'disabled' }),
      link('both', { status: 'disabled', expiresAt: past }),
      link('ends-now', { expiresAt: now }),
    );
    expect(await resolve('old')).toEqual({ kind: 'expired' });
    expect(await resolve('paused')).toEqual({ kind: 'disabled' });
    expect(await resolve('both')).toEqual({ kind: 'disabled' });
    expect(await resolve('ends-now')).toEqual({ kind: 'expired' });
  });

  it('reports blocked links before anything their owner set', async () => {
    const { resolve } = setup(
      link('blocked', { blockedAt: now, blockReason: 'phishing' }),
      link('blocked-paused', {
        status: 'disabled',
        expiresAt: new Date(now.getTime() - 1),
        blockedAt: now,
        blockReason: 'spam',
      }),
    );
    expect(await resolve('blocked')).toEqual({ kind: 'blocked' });
    expect(await resolve('blocked-paused')).toEqual({ kind: 'blocked' });
  });

  it('reports links to a blocked domain, also cached ones, until the entry goes', async () => {
    const { resolve, links } = setup(
      link('shop', { targetUrl: 'https://shop.bad.example/offer' }),
      link('elsewhere', { targetUrl: 'https://notbad.example/' }),
    );
    expect(await resolve('shop')).toMatchObject({ kind: 'redirect' });
    await settle();

    links.blockedDomains.add('bad.example');
    expect(await resolve('shop')).toEqual({ kind: 'blocked' });
    expect(await resolve('elsewhere')).toMatchObject({ kind: 'redirect' });

    links.blockedDomains.delete('bad.example');
    expect(await resolve('shop')).toMatchObject({ kind: 'redirect' });
  });

  it('checks the expiry of cached links on every request', async () => {
    const { resolve, cache } = setup();
    cache.entries.set('cached', {
      id: link('cached').id,
      targetUrl: 'https://example.com/',
      status: 'active',
      expiresAt: new Date(now.getTime() - 1),
      blockedAt: null,
    });
    expect(await resolve('cached')).toEqual({ kind: 'expired' });
  });

  it('falls back to the database when the cache fails', async () => {
    const { resolve, cache, cacheErrors } = setup(link('launch'));
    cache.failing = true;
    expect(await resolve('launch')).toMatchObject({ kind: 'redirect' });
    await settle();
    // The failed read and the failed write.
    expect(cacheErrors).toHaveLength(2);
  });
});
