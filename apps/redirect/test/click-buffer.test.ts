import { visitorHash } from '@kandlink/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createClickBuffer } from '../src/click-buffer.ts';

import type { PendingClick } from '../src/click-buffer.ts';
import type { DailySalts } from '../src/daily-salt.ts';
import type { ClickWriter, CountryLookup, NewClick } from '@kandlink/core';

const salt = new Uint8Array(32).fill(3);
const iphone =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

class FakeWriter implements ClickWriter {
  readonly batches: NewClick[][] = [];
  failing = false;

  insertMany(clicks: readonly NewClick[]): Promise<number> {
    if (this.failing) {
      return Promise.reject(new Error('database down'));
    }
    this.batches.push([...clicks]);
    return Promise.resolve(clicks.length);
  }

  get stored(): NewClick[] {
    return this.batches.flat();
  }
}

function click(index = 0): PendingClick {
  return {
    linkId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    clickedAt: new Date(Date.UTC(2026, 11, 14, 10, 0, 0)),
    referer: 'https://news.example.org/a?b=c',
    userAgent: iphone,
    clientAddress: '203.0.113.7',
  };
}

function setup(options: { batchSize?: number; capacity?: number; country?: CountryLookup } = {}) {
  const writer = new FakeWriter();
  const days: string[] = [];
  const salts: DailySalts = {
    forDay: (day) => {
      days.push(day);
      return Promise.resolve(salt);
    },
  };
  const warnings: unknown[] = [];
  const errors: unknown[] = [];
  const buffer = createClickBuffer({
    writer,
    salts,
    logger: {
      warn: (details: unknown) => {
        warnings.push(details);
      },
      error: (details: unknown) => {
        errors.push(details);
      },
    },
    flushIntervalMs: 1000,
    ...options,
  });
  return { writer, buffer, days, warnings, errors };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('click buffer', () => {
  it('writes the clicks of the last second in one batch', async () => {
    const { buffer, writer } = setup();
    buffer.record(click(1));
    buffer.record(click(2));
    expect(writer.batches).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(writer.batches).toHaveLength(1);
    expect(writer.stored.map((stored) => stored.linkId)).toEqual([
      click(1).linkId,
      click(2).linkId,
    ]);
    await buffer.close();
  });

  it('stores the referrer host, country, device, browser and system, and a salted hash instead of the address', async () => {
    const looked: string[] = [];
    const { buffer, writer, days } = setup({
      country: (address) => {
        looked.push(address);
        return 'DE';
      },
    });
    buffer.record(click());
    await buffer.flush();
    expect(writer.stored).toEqual([
      {
        linkId: click().linkId,
        clickedAt: click().clickedAt,
        referrerHost: 'news.example.org',
        country: 'DE',
        deviceType: 'mobile',
        browser: 'Safari',
        os: 'iOS',
        visitorHash: visitorHash(salt, '203.0.113.7', iphone),
      },
    ]);
    expect(looked).toEqual(['203.0.113.7']);
    expect(JSON.stringify(writer.stored)).not.toContain('203.0.113');
    expect(days).toEqual(['2026-12-14']);
    await buffer.close();
  });

  it('leaves the country empty without a country database or a client address', async () => {
    const { buffer, writer } = setup();
    buffer.record(click());
    await buffer.flush();
    const looked: string[] = [];
    const withDatabase = setup({
      country: (address) => {
        looked.push(address);
        return 'DE';
      },
    });
    withDatabase.buffer.record({ ...click(), clientAddress: null });
    await withDatabase.buffer.flush();
    expect(writer.stored.map((stored) => stored.country)).toEqual([null]);
    expect(withDatabase.writer.stored.map((stored) => stored.country)).toEqual([null]);
    expect(looked).toEqual([]);
    await buffer.close();
    await withDatabase.buffer.close();
  });

  it('writes at once when a full batch is waiting', async () => {
    const { buffer, writer } = setup({ batchSize: 3 });
    for (let index = 0; index < 7; index += 1) {
      buffer.record(click(index));
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(writer.batches.map((batch) => batch.length)).toEqual([3, 3, 1]);
    await buffer.close();
  });

  it('keeps clicks while the database is down and writes them later', async () => {
    const { buffer, writer, errors } = setup();
    writer.failing = true;
    buffer.record(click(1));
    await vi.advanceTimersByTimeAsync(1000);
    expect(errors).toHaveLength(1);
    buffer.record(click(2));
    writer.failing = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(writer.stored.map((stored) => stored.linkId)).toEqual([
      click(1).linkId,
      click(2).linkId,
    ]);
    await buffer.close();
  });

  it('drops and counts clicks beyond its capacity', async () => {
    const { buffer, writer, warnings } = setup({ capacity: 2 });
    writer.failing = true;
    buffer.record(click(1));
    buffer.record(click(2));
    buffer.record(click(3));
    expect(warnings).toEqual([{ dropped: 1, capacity: 2 }]);
    writer.failing = false;
    await buffer.flush();
    expect(writer.stored).toHaveLength(2);
    await buffer.close();
  });

  it('writes what is left when closed and takes no more clicks', async () => {
    const { buffer, writer } = setup();
    buffer.record(click(1));
    await buffer.close();
    expect(writer.stored).toHaveLength(1);
    buffer.record(click(2));
    await vi.advanceTimersByTimeAsync(5000);
    expect(writer.stored).toHaveLength(1);
  });

  it('reports clicks it could not write before shutting down', async () => {
    const { buffer, writer, errors } = setup();
    writer.failing = true;
    buffer.record(click(1));
    await buffer.close();
    expect(errors).toContainEqual({ lost: 1 });
  });
});
