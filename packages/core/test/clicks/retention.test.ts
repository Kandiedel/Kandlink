import { describe, expect, it } from 'vitest';

import {
  clickRetentionDaysSchema,
  defaultClickRetentionDays,
  retentionCutoffDay,
} from '../../src/clicks/index.ts';

describe('click retention', () => {
  it('keeps 90 days by default and accepts 2 to 365 days', () => {
    expect(clickRetentionDaysSchema.parse(undefined)).toBe(defaultClickRetentionDays);
    expect(defaultClickRetentionDays).toBe(90);
    expect(clickRetentionDaysSchema.parse('2')).toBe(2);
    expect(clickRetentionDaysSchema.parse('365')).toBe(365);
    for (const invalid of ['1', '366', '30.5', 'many', '']) {
      expect(clickRetentionDaysSchema.safeParse(invalid).success, invalid).toBe(false);
    }
  });

  it('keeps today and the full days before it, whatever the time of day', () => {
    expect(retentionCutoffDay(new Date('2026-12-14T00:00:00Z'), 90)).toBe('2026-09-15');
    expect(retentionCutoffDay(new Date('2026-12-14T23:59:59Z'), 90)).toBe('2026-09-15');
    expect(retentionCutoffDay(new Date('2026-03-01T12:00:00Z'), 2)).toBe('2026-02-27');
  });
});
