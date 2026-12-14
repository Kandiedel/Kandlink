import { randomBytes } from 'node:crypto';

import type { ValkeyClient } from '@kandlink/rate-limit';

/** Salts live two days: the day itself, plus clicks of the day flushed after midnight. */
export const dailySaltSeconds = 2 * 24 * 60 * 60;

const keyPrefix = 'visitor-salt:v1:';
const saltBytes = 32;
/** While Valkey is down, ask again at most this often. */
const retryIntervalMs = 60_000;

export interface DailySalts {
  /** The salt of a UTC day (`YYYY-MM-DD`). Never fails. */
  forDay(day: string): Promise<Uint8Array>;
}

/** Where the shared salts live: Valkey in production. */
export interface SaltStore {
  /** Stores the salt of a day unless one exists, expiring after `seconds`. */
  createIfAbsent(day: string, salt: string, seconds: number): Promise<void>;
  read(day: string): Promise<string | null>;
}

export function createValkeySaltStore(client: ValkeyClient): SaltStore {
  return {
    async createIfAbsent(day, salt, seconds) {
      await client.set(keyPrefix + day, salt, {
        condition: 'NX',
        expiration: { type: 'EX', value: seconds },
      });
    },
    read: (day) => client.get(keyPrefix + day),
  };
}

export interface DailySaltOptions {
  readonly store: SaltStore;
  readonly onUnavailable: (error: unknown) => void;
  readonly now?: () => number;
}

interface Entry {
  readonly salt: Uint8Array;
  /** Shared through Valkey by all instances, or this instance's own fallback. */
  readonly shared: boolean;
  readonly fetchedAt: number;
}

/**
 * Random salts for the visitor hash, one per UTC day, shared by all instances through
 * Valkey (created there by whichever instance asks first) and deleted by Valkey after two
 * days. Without the salt the hashes cannot be recomputed from an address. When Valkey is
 * unreachable, the instance uses its own random salt for the day: visitors may then be
 * counted once per instance, which is better than not counting clicks.
 */
export function createDailySalts({
  store,
  onUnavailable,
  now = () => performance.now(),
}: DailySaltOptions): DailySalts {
  const entries = new Map<string, Entry>();

  async function fromValkey(day: string): Promise<Uint8Array> {
    await store.createIfAbsent(day, randomBytes(saltBytes).toString('base64'), dailySaltSeconds);
    const stored = await store.read(day);
    const salt = stored === null ? null : Buffer.from(stored, 'base64');
    if (salt?.length !== saltBytes) {
      throw new Error('The visitor salt in Valkey is missing or malformed');
    }
    return salt;
  }

  function keepRecent(day: string): void {
    for (const known of entries.keys()) {
      if (known < day && entries.size > 2) {
        entries.delete(known);
      }
    }
  }

  return {
    async forDay(day) {
      const entry = entries.get(day);
      if (entry !== undefined && (entry.shared || now() - entry.fetchedAt < retryIntervalMs)) {
        return entry.salt;
      }
      try {
        const salt = await fromValkey(day);
        entries.set(day, { salt, shared: true, fetchedAt: now() });
        keepRecent(day);
        return salt;
      } catch (error) {
        onUnavailable(error);
        const salt = entry?.salt ?? randomBytes(saltBytes);
        entries.set(day, { salt, shared: false, fetchedAt: now() });
        keepRecent(day);
        return salt;
      }
    },
  };
}
