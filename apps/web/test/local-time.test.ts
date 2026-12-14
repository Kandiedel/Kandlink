import { describe, expect, it } from 'vitest';

import { isTimeZone, parseLocalDateTime, toLocalDateTime } from '../app/lib/local-time.ts';

describe('parseLocalDateTime', () => {
  it('reads a wall-clock time in the given zone', () => {
    expect(parseLocalDateTime('2099-07-01T12:00', 'UTC')?.toISOString()).toBe(
      '2099-07-01T12:00:00.000Z',
    );
    // Summer and winter time in Berlin.
    expect(parseLocalDateTime('2099-07-01T12:00', 'Europe/Berlin')?.toISOString()).toBe(
      '2099-07-01T10:00:00.000Z',
    );
    expect(parseLocalDateTime('2099-01-15T12:00', 'Europe/Berlin')?.toISOString()).toBe(
      '2099-01-15T11:00:00.000Z',
    );
    expect(parseLocalDateTime('2099-01-15T12:00', 'America/New_York')?.toISOString()).toBe(
      '2099-01-15T17:00:00.000Z',
    );
    expect(parseLocalDateTime('2099-01-15T12:00', 'Asia/Kolkata')?.toISOString()).toBe(
      '2099-01-15T06:30:00.000Z',
    );
  });

  it('handles the hours around a daylight saving change', () => {
    // 2027-03-28: Berlin skips 02:00 to 03:00 and repeats 02:00 to 03:00 on 2027-10-31.
    expect(parseLocalDateTime('2027-03-28T01:30', 'Europe/Berlin')?.toISOString()).toBe(
      '2027-03-28T00:30:00.000Z',
    );
    expect(parseLocalDateTime('2027-03-28T03:30', 'Europe/Berlin')?.toISOString()).toBe(
      '2027-03-28T01:30:00.000Z',
    );
    expect(parseLocalDateTime('2027-03-28T02:30', 'Europe/Berlin')?.toISOString()).toBe(
      '2027-03-28T01:30:00.000Z',
    );
    expect(parseLocalDateTime('2027-10-31T03:30', 'Europe/Berlin')?.toISOString()).toBe(
      '2027-10-31T02:30:00.000Z',
    );
  });

  it('treats the empty string as no date', () => {
    expect(parseLocalDateTime('', 'UTC')).toBeNull();
  });

  it.each(['2099-02-30T12:00', '2099-13-01T12:00', '2099-01-01T24:00', '2099-01-01', 'soon'])(
    'refuses %s',
    (value) => {
      expect(parseLocalDateTime(value, 'UTC')).toBeUndefined();
    },
  );

  it('refuses unknown zones', () => {
    expect(parseLocalDateTime('2099-01-01T12:00', 'Mars/Olympus')).toBeUndefined();
  });
});

describe('toLocalDateTime', () => {
  it('formats an instant for a datetime-local field in the given zone', () => {
    const instant = new Date('2099-07-01T10:00:00.000Z');
    expect(toLocalDateTime(instant, 'UTC')).toBe('2099-07-01T10:00');
    expect(toLocalDateTime(instant, 'Europe/Berlin')).toBe('2099-07-01T12:00');
  });

  it('is the inverse of parseLocalDateTime', () => {
    for (const zone of ['UTC', 'Europe/Berlin', 'America/New_York', 'Australia/Adelaide']) {
      const parsed = parseLocalDateTime('2099-11-05T08:45', zone);
      expect(parsed === null || parsed === undefined).toBe(false);
      if (parsed instanceof Date) {
        expect(toLocalDateTime(parsed, zone)).toBe('2099-11-05T08:45');
      }
    }
  });
});

describe('isTimeZone', () => {
  it.each([
    ['Europe/Berlin', true],
    ['UTC', true],
    ['', false],
    ['Mars/Olympus', false],
    ['x'.repeat(65), false],
  ])('%s → %s', (value, expected) => {
    expect(isTimeZone(value)).toBe(expected);
  });
});
