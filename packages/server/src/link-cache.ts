import { z } from 'zod';

import type { LinkCacheInvalidation, RedirectCache, RedirectTarget } from '@kandlink/core';
import type { ValkeyClient } from '@kandlink/rate-limit';

/**
 * How long a link stays cached. The web app drops the entry on every change, so this only
 * bounds how long a copy can be stale when that fails (Valkey briefly unreachable, or a
 * lookup that raced with the change).
 */
export const linkCacheSeconds = 300;

/** How long an unknown code is remembered. Creating a link with that code drops it too. */
export const missingLinkCacheSeconds = 60;

/** The version in the key lets a new entry format start with an empty cache. */
const keyPrefix = 'link-cache:v1:';

const entrySchema = z.union([
  z.object({ missing: z.literal(true) }),
  z.object({
    id: z.uuid(),
    targetUrl: z.string().min(1),
    status: z.enum(['active', 'disabled']),
    expiresAt: z.iso.datetime().nullable(),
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
      const value = await client.get(keyPrefix + code);
      if (value === null) {
        return undefined;
      }
      const entry = parseEntry(value);
      if (entry === undefined || 'missing' in entry) {
        return entry === undefined ? undefined : null;
      }
      return { ...entry, expiresAt: entry.expiresAt === null ? null : new Date(entry.expiresAt) };
    },

    async set(code, target) {
      const value =
        target === null ? { missing: true } : { ...target, expiresAt: serializeDate(target) };
      await client.set(keyPrefix + code, JSON.stringify(value), {
        expiration: {
          type: 'EX',
          value: target === null ? missingLinkCacheSeconds : linkCacheSeconds,
        },
      });
    },

    async invalidate(code) {
      await client.del(keyPrefix + code);
    },
  };
}

function serializeDate(target: RedirectTarget): string | null {
  return target.expiresAt?.toISOString() ?? null;
}

function parseEntry(value: string): z.infer<typeof entrySchema> | undefined {
  try {
    const result = entrySchema.safeParse(JSON.parse(value));
    return result.success ? result.data : undefined;
  } catch {
    return undefined;
  }
}
