import { createHash } from 'node:crypto';

/**
 * Counts unique visitors per day without storing who they are: SHA-256 over a random salt
 * of the day, the client address and the user agent. The salt is deleted after the day, so
 * the hash cannot be recomputed from an address later and does not link days together.
 */
export function visitorHash(
  dailySalt: Uint8Array,
  clientAddress: string | null,
  userAgent: string | null,
): Buffer {
  return (
    createHash('sha256')
      .update(dailySalt)
      // Separators keep the fields apart: "1.2.3.4" + "5x" never equals "1.2.3.45" + "x".
      .update('\0')
      .update(clientAddress ?? '')
      .update('\0')
      .update(userAgent ?? '')
      .digest()
  );
}

/** The UTC day a click belongs to, e.g. `2026-12-14`: the scope of a daily salt. */
export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}
