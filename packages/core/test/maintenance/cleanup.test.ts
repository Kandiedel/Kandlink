import { describe, expect, it } from 'vitest';

import {
  cleanupCutoffs,
  defaultSessionPolicy,
  resolvedReportRetentionDays,
} from '../../src/index.ts';

describe('cleanupCutoffs', () => {
  it('derives the cutoffs from the session policy and the report retention', () => {
    const now = new Date(Date.UTC(2026, 11, 15, 12));
    expect(resolvedReportRetentionDays).toBe(90);
    expect(cleanupCutoffs(now)).toEqual({
      now,
      sessionsIdleSince: new Date(now.getTime() - defaultSessionPolicy.idleTimeoutMs),
      reportsResolvedBefore: new Date(Date.UTC(2026, 8, 16, 12)),
    });
    expect(
      cleanupCutoffs(now, { ...defaultSessionPolicy, idleTimeoutMs: 60_000 }).sessionsIdleSince,
    ).toEqual(new Date(Date.UTC(2026, 11, 15, 11, 59)));
  });
});
