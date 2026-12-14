import { describe, expect, it } from 'vitest';

import { utcDay, visitorHash } from '../../src/clicks/index.ts';

const salt = new Uint8Array(32).fill(7);
const otherSalt = new Uint8Array(32).fill(8);

describe('visitorHash', () => {
  it('is a stable 32-byte digest for the same visitor and day', () => {
    const hash = visitorHash(salt, '203.0.113.7', 'Agent');
    expect(hash).toHaveLength(32);
    expect(visitorHash(salt, '203.0.113.7', 'Agent').equals(hash)).toBe(true);
  });

  it('differs for another salt, address or user agent', () => {
    const hash = visitorHash(salt, '203.0.113.7', 'Agent');
    expect(visitorHash(otherSalt, '203.0.113.7', 'Agent').equals(hash)).toBe(false);
    expect(visitorHash(salt, '203.0.113.8', 'Agent').equals(hash)).toBe(false);
    expect(visitorHash(salt, '203.0.113.7', 'Other').equals(hash)).toBe(false);
  });

  it('keeps the fields apart', () => {
    expect(visitorHash(salt, '1.2.3.4', '5x').equals(visitorHash(salt, '1.2.3.45', 'x'))).toBe(
      false,
    );
  });

  it('works without address or user agent', () => {
    expect(visitorHash(salt, null, null)).toHaveLength(32);
  });
});

describe('utcDay', () => {
  it('uses the UTC date', () => {
    expect(utcDay(new Date('2026-12-14T23:30:00-02:00'))).toBe('2026-12-15');
  });
});
