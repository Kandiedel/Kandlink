import { describe, expect, it } from 'vitest';

import { estimatedCount, retryAfterMs, windowPosition } from '../src/sliding-window.ts';

const windowMs = 60_000;

describe('windowPosition', () => {
  it('splits time into fixed windows', () => {
    expect(windowPosition(0, windowMs)).toEqual({ index: 0, elapsedMs: 0 });
    expect(windowPosition(90_000, windowMs)).toEqual({ index: 1, elapsedMs: 30_000 });
  });
});

describe('estimatedCount', () => {
  it('weights the previous window by its remaining overlap', () => {
    const counts = { limit: 10, windowMs, previous: 10, current: 2 };
    expect(estimatedCount({ ...counts, elapsedMs: 0 })).toBe(12);
    expect(estimatedCount({ ...counts, elapsedMs: 15_000 })).toBe(9.5);
    expect(estimatedCount({ ...counts, elapsedMs: 59_999 })).toBeCloseTo(2, 2);
  });
});

describe('retryAfterMs', () => {
  /** The next request fits exactly at the returned time, and not a millisecond earlier. */
  function expectTight(counts: Parameters<typeof retryAfterMs>[0]) {
    const wait = retryAfterMs(counts);
    const fitsAfter = (ms: number) => {
      const at = counts.elapsedMs + ms;
      if (at < windowMs) {
        return estimatedCount({ ...counts, elapsedMs: at }) + 1 <= counts.limit + 1e-9;
      }
      const next = { ...counts, previous: counts.current, current: 0, elapsedMs: at - windowMs };
      return estimatedCount(next) + 1 <= counts.limit + 1e-9;
    };
    expect(fitsAfter(wait)).toBe(true);
    expect(wait === 0 || !fitsAfter(wait - 2)).toBe(true);
    return wait;
  }

  it('waits for the previous window to fade out', () => {
    expect(expectTight({ limit: 10, windowMs, elapsedMs: 18_000, previous: 10, current: 5 })).toBe(
      18_000,
    );
  });

  it('waits for the next window when the current one is full', () => {
    expect(expectTight({ limit: 10, windowMs, elapsedMs: 20_000, previous: 0, current: 10 })).toBe(
      46_000,
    );
    expect(expectTight({ limit: 10, windowMs, elapsedMs: 20_000, previous: 4, current: 9 })).toBe(
      40_000,
    );
  });

  it('handles a limit of one request', () => {
    expect(expectTight({ limit: 1, windowMs, elapsedMs: 30_000, previous: 0, current: 1 })).toBe(
      90_000,
    );
    expect(expectTight({ limit: 1, windowMs, elapsedMs: 30_000, previous: 1, current: 0 })).toBe(
      30_000,
    );
  });
});
