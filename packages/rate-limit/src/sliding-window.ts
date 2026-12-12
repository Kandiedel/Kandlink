// Sliding window counter: one counter per fixed window, and the previous window's count
// weighted by how much of it still overlaps the sliding window. Two integers per key and
// window, whatever the request rate, with an error that only ever errs on the strict side
// when traffic was spread evenly.

export interface WindowPosition {
  /** Number of the fixed window that contains `nowMs`. */
  readonly index: number;
  /** Milliseconds since that window started. */
  readonly elapsedMs: number;
}

export function windowPosition(nowMs: number, windowMs: number): WindowPosition {
  return { index: Math.floor(nowMs / windowMs), elapsedMs: nowMs % windowMs };
}

export interface WindowCounts {
  readonly limit: number;
  readonly windowMs: number;
  readonly elapsedMs: number;
  /** Requests counted in the previous fixed window. */
  readonly previous: number;
  /** Requests counted in the current fixed window. */
  readonly current: number;
}

/** Requests in the sliding window that ends now. */
export function estimatedCount({ windowMs, elapsedMs, previous, current }: WindowCounts): number {
  return (previous * (windowMs - elapsedMs)) / windowMs + current;
}

/**
 * Milliseconds until one more request fits, if no other request arrives meanwhile. Either
 * the previous window's weight fades out enough during the current window, or the next
 * window starts and the current count fades out in turn.
 */
export function retryAfterMs(counts: WindowCounts): number {
  const { limit, windowMs, elapsedMs, previous, current } = counts;
  const untilWindowEnd = windowMs - elapsedMs;
  const room = limit - 1 - current;
  if (room >= 0) {
    if (previous === 0) {
      return 0;
    }
    // previous * (windowMs - t) / windowMs <= room
    const fitsAt = windowMs - (room * windowMs) / previous;
    if (fitsAt < windowMs) {
      return Math.max(0, Math.ceil(fitsAt - elapsedMs));
    }
  }
  // In the next window: current * (windowMs - t) / windowMs + 1 <= limit
  const fitsAtInNext = current === 0 ? 0 : windowMs * (1 - (limit - 1) / current);
  return Math.ceil(untilWindowEnd + Math.max(0, fitsAtInNext));
}
