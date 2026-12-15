import { isShortCode } from './codes.ts';
import { linkState } from './links.ts';

import type { BlockedDomainList } from './blocked-domains.ts';
import type { LinkStatus } from './ports.ts';

/** What the redirect service needs of a link; nothing about its owner. */
export interface RedirectTarget {
  readonly id: string;
  readonly targetUrl: string;
  readonly status: LinkStatus;
  readonly expiresAt: Date | null;
  readonly blockedAt: Date | null;
}

/** The links table as the redirect service sees it (read-only, by code). */
export interface RedirectTargetSource {
  findByCode(code: string): Promise<RedirectTarget | null>;
}

/**
 * A cache in front of the source. `get` resolves to `undefined` on a miss and to `null` for
 * a code remembered as unknown, so that repeated requests for it spare the database.
 */
export interface RedirectCache {
  get(code: string): Promise<RedirectTarget | null | undefined>;
  set(code: string, target: RedirectTarget | null): Promise<void>;
}

/** Called by everything that changes a link, so the redirect service does not serve it stale. */
export interface LinkCacheInvalidation {
  invalidate(code: string): Promise<void>;
}

export type RedirectOutcome =
  | { readonly kind: 'redirect'; readonly target: RedirectTarget }
  | { readonly kind: 'notFound' }
  | { readonly kind: 'expired' }
  | { readonly kind: 'disabled' }
  | { readonly kind: 'blocked' };

export interface RedirectResolverOptions {
  readonly source: RedirectTargetSource;
  /** The domains nobody may link to; checked on every visit, after the cache. */
  readonly blockedDomains: Pick<BlockedDomainList, 'blocks'>;
  readonly cache: RedirectCache;
  /** A failing cache never fails a redirect: the database answers instead. */
  readonly onCacheError: (error: unknown) => void;
  readonly now?: () => Date;
}

export type RedirectResolver = (code: string) => Promise<RedirectOutcome>;

/**
 * Looks up a short code: cache first, then the database, whose answer (also "unknown") is
 * cached for the next request. The blocklist of domains is checked after the cache, so a
 * new entry also stops links that are cached. Codes that cannot exist are refused without any lookup.
 */
export function createRedirectResolver({
  source,
  blockedDomains,
  cache,
  onCacheError,
  now = () => new Date(),
}: RedirectResolverOptions): RedirectResolver {
  async function cached(code: string): Promise<RedirectTarget | null | undefined> {
    try {
      return await cache.get(code);
    } catch (error) {
      onCacheError(error);
      return undefined;
    }
  }

  return async (code) => {
    if (!isShortCode(code)) {
      return { kind: 'notFound' };
    }
    let target = await cached(code);
    if (target === undefined) {
      target = await source.findByCode(code);
      // Not awaited: storing in the cache must not delay the visitor.
      cache.set(code, target).catch(onCacheError);
    }
    if (target === null) {
      return { kind: 'notFound' };
    }
    const targetBlocked = blockedDomains.blocks(target.targetUrl);
    const state = linkState({ ...target, targetBlocked }, now());
    return state === 'active' ? { kind: 'redirect', target } : { kind: state };
  };
}
