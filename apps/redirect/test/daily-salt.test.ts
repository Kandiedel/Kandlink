import { describe, expect, it } from 'vitest';

import { createDailySalts, dailySaltSeconds } from '../src/daily-salt.ts';

import type { SaltStore } from '../src/daily-salt.ts';

/** Shared salts in memory, like Valkey with SET NX EX and GET. */
class FakeSaltStore implements SaltStore {
  readonly values = new Map<string, string>();
  readonly expirations: number[] = [];
  failing = false;

  createIfAbsent(day: string, salt: string, seconds: number): Promise<void> {
    if (this.failing) {
      return Promise.reject(new Error('Valkey down'));
    }
    this.expirations.push(seconds);
    if (!this.values.has(day)) {
      this.values.set(day, salt);
    }
    return Promise.resolve();
  }

  read(day: string): Promise<string | null> {
    return this.failing
      ? Promise.reject(new Error('Valkey down'))
      : Promise.resolve(this.values.get(day) ?? null);
  }
}

function setup() {
  const valkey = new FakeSaltStore();
  const errors: unknown[] = [];
  let time = 0;
  const salts = createDailySalts({
    store: valkey,
    onUnavailable: (error) => {
      errors.push(error);
    },
    now: () => time,
  });
  return {
    valkey,
    salts,
    errors,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

describe('daily salts', () => {
  it('creates one random 32-byte salt per day in Valkey that expires after two days', async () => {
    const { salts, valkey } = setup();
    const salt = await salts.forDay('2026-12-14');
    expect(salt).toHaveLength(32);
    expect(valkey.values.get('2026-12-14')).toBe(Buffer.from(salt).toString('base64'));
    expect(valkey.expirations).toEqual([dailySaltSeconds]);
    expect(dailySaltSeconds).toBe(172_800);
    expect(await salts.forDay('2026-12-15')).not.toEqual(salt);
  });

  it('shares the salt with other instances', async () => {
    const first = setup();
    const second = setup();
    const shared = first.valkey;
    const other = createDailySalts({ store: shared, onUnavailable: () => undefined });
    const salt = await first.salts.forDay('2026-12-14');
    expect(await other.forDay('2026-12-14')).toEqual(salt);
    expect(await second.salts.forDay('2026-12-14')).not.toEqual(salt);
  });

  it('asks Valkey once per day', async () => {
    const { salts, valkey } = setup();
    await salts.forDay('2026-12-14');
    valkey.failing = true;
    await salts.forDay('2026-12-14');
    expect(valkey.expirations).toHaveLength(1);
  });

  it('falls back to a salt of its own while Valkey is down and retries after a minute', async () => {
    const { salts, valkey, errors, advance } = setup();
    valkey.failing = true;
    const local = await salts.forDay('2026-12-14');
    expect(local).toHaveLength(32);
    expect(await salts.forDay('2026-12-14')).toEqual(local);
    expect(errors).toHaveLength(1);

    valkey.failing = false;
    advance(30_000);
    expect(await salts.forDay('2026-12-14')).toEqual(local);
    advance(30_000);
    const shared = await salts.forDay('2026-12-14');
    expect(valkey.values.get('2026-12-14')).toBe(Buffer.from(shared).toString('base64'));
  });

  it('does not trust a malformed salt from Valkey', async () => {
    const { salts, valkey, errors } = setup();
    valkey.values.set('2026-12-14', 'too-short');
    expect(await salts.forDay('2026-12-14')).toHaveLength(32);
    expect(errors).toHaveLength(1);
  });
});
