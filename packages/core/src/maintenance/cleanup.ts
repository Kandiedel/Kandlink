import { defaultSessionPolicy } from '../accounts/sessions.ts';

import type { SessionPolicy } from '../accounts/sessions.ts';

/**
 * What the daily cleanup removes (`pnpm jobs:cleanup`): rows that no request can use any
 * more, and reports an admin dealt with long ago. Nothing here is visible to anyone: every
 * row it deletes is already refused or hidden by the services.
 */

/** Days a resolved abuse report is kept, counted from when it was resolved. */
export const resolvedReportRetentionDays = 90;

const dayMs = 86_400_000;

export interface CleanupCutoffs {
  /** Sessions, tokens and pending email changes that expired at or before this. */
  readonly now: Date;
  /** Sessions last used at or before this are idle for too long. */
  readonly sessionsIdleSince: Date;
  /** Reports resolved at or before this are deleted. */
  readonly reportsResolvedBefore: Date;
}

export function cleanupCutoffs(
  now: Date,
  sessionPolicy: SessionPolicy = defaultSessionPolicy,
): CleanupCutoffs {
  return {
    now,
    sessionsIdleSince: new Date(now.getTime() - sessionPolicy.idleTimeoutMs),
    reportsResolvedBefore: new Date(now.getTime() - resolvedReportRetentionDays * dayMs),
  };
}

/** Rows one run deleted, per table. */
export interface CleanupResult {
  /** Email changes that were not confirmed in time, with their remaining links. */
  readonly pendingEmailChanges: number;
  /** Expired or used tokens (confirmation, reset and email change links). */
  readonly userTokens: number;
  /** Expired sessions and sessions idle for too long. */
  readonly sessions: number;
  /** Reports resolved more than `resolvedReportRetentionDays` days ago. */
  readonly abuseReports: number;
}

export interface Cleanup {
  /**
   * Deletes everything the cutoffs make obsolete, in small batches, so no table is locked for
   * long. Safe to run again and on several hosts at once.
   */
  run(cutoffs: CleanupCutoffs): Promise<CleanupResult>;
}
