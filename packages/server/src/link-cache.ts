import { z } from 'zod';

import type { LinkCacheInvalidation, RedirectCache } from '@kandlink/core';
import type { ValkeyClient } from '@kandlink/rate-limit';

/**
 * How long a link stays cached. The web app drops the entry on every change, so this only
 * bounds how long a copy can be stale when that fails (Valkey briefly unreachable, or a
 * lookup that raced with the change).
 */
export const linkCacheSeconds = 300;

/** How long an unknown code is remembered. Creating a link with that code drops it too. */
export const missingLinkCacheSeconds = 60;

/**
 * The version in the key lets a new entry format start with an empty cache. v2 added
 * `blockedAt`.
 */
const keyPrefix = 'link-cache:v2:';

/** The Valkey key of a code's entry. */
export function linkCacheKey(code: string): string {
  return keyPrefix + code;
}

const entrySchema = z.union([
  z.object({ missing: z.literal(true) }),
  z.object({
    id: z.uuid(),
    targetUrl: z.string().min(1),
    status: z.enum(['active', 'disabled']),
    expiresAt: z.iso.datetime().nullable(),
    blockedAt: z.iso.datetime().nullable(),
  }),
]);

export type LinkCache = RedirectCache & LinkCacheInvalidation;

/**
 * The link cache in Valkey, shared by the redirect service (reads and fills it) and the web
 * app (drops entries). Entries are validated when read: whatever is in Valkey is outside
 * data, and an unreadable entry counts as a miss.
 */
export function createValkeyLinkCache(client: ValkeyClient): LinkCache {
  return {
    async get(code) {
      const value = await client.get(linkCacheKey(code));
      if (value === null) {
        return undefined;
      }
      const entry = parseEntry(value);
      if (entry === undefined || 'missing' in entry) {
        return entry === undefined ? undefined : null;
      }
      return {
        ...entry,
        expiresAt: toDate(entry.expiresAt),
        blockedAt: toDate(entry.blockedAt),
      };
    },

    async set(code, target) {
      const value =
        target === null
          ? { missing: true }
          : {
              ...target,
              expiresAt: target.expiresAt?.toISOString() ?? null,
              blockedAt: target.blockedAt?.toISOString() ?? null,
            };
      await client.set(linkCacheKey(code), JSON.stringify(value), {
        expiration: {
          type: 'EX',
          value: target === null ? missingLinkCacheSeconds : linkCacheSeconds,
        },
      });
    },

    async invalidate(code) {
      await client.del(linkCacheKey(code));
    },
  };
}

function toDate(value: string | null): Date | null {
  return value === null ? null : new Date(value);
}

function parseEntry(value: string): z.infer<typeof entrySchema> | undefined {
  try {
    const result = entrySchema.safeParse(JSON.parse(value));
    return result.success ? result.data : undefined;
  } catch {
    return undefined;
  }
}
