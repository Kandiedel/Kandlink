import { ValidationError } from '../errors.ts';
import { normalizeUsername } from './credentials.ts';
import { defaultArgon2Parameters, verifyPassword } from './password.ts';

import type { StatisticsDimension } from '../clicks/statistics.ts';
import type { LinkBlockReason, LinkStatus } from '../links/ports.ts';
import type { LinkCacheInvalidation } from '../links/redirects.ts';
import type { ApiKeyScope } from './api-keys.ts';
import type { Argon2Parameters } from './password.ts';
import type {
  AccountDataRepository,
  AccountUser,
  EmailChangeStage,
  ExportedLinkDay,
  UserRepository,
} from './ports.ts';
import type { SessionService } from './sessions.ts';
import type { Locale } from '@kandlink/i18n';

/** Bumped whenever a field changes meaning or goes away; new fields keep the version. */
export const accountExportFormatVersion = 1;

/** One value of a dimension and its clicks; `null` stands for "unknown". */
export interface ExportedCount {
  readonly value: string | null;
  readonly clicks: number;
}

export interface ExportedDay {
  readonly day: string;
  readonly clicks: number;
  readonly uniqueVisitors: number;
  readonly referrers: readonly ExportedCount[];
  readonly countries: readonly ExportedCount[];
  readonly deviceTypes: readonly ExportedCount[];
  readonly browsers: readonly ExportedCount[];
  readonly operatingSystems: readonly ExportedCount[];
}

export interface ExportedLink {
  readonly code: string;
  readonly shortUrl: string;
  readonly isAlias: boolean;
  readonly targetUrl: string;
  readonly title: string | null;
  readonly status: LinkStatus;
  readonly expiresAt: string | null;
  /** When and why an admin blocked the link; both `null` unless it is blocked. */
  readonly blockedAt: string | null;
  readonly blockReason: LinkBlockReason | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** Per UTC day, oldest first; days without clicks are left out. */
  readonly days: readonly ExportedDay[];
}

export interface ExportedSession {
  /** The session that made the export. */
  readonly current: boolean;
  /** Coarse, e.g. "Firefox · Windows"; `null` when it could not be told. */
  readonly device: string | null;
  readonly createdAt: string;
  readonly lastSeenAt: string;
}

export interface ExportedApiKey {
  readonly name: string;
  /** The visible part of the key; the key itself is never stored. */
  readonly prefix: string;
  readonly scopes: readonly ApiKeyScope[];
  readonly createdAt: string;
  readonly lastUsedAt: string | null;
  readonly revokedAt: string | null;
}

/**
 * Everything stored about an account that is its owner's to take along, as plain JSON:
 * times are ISO 8601 strings in UTC. Left out on purpose: the password hash, digests of
 * tokens, sessions and keys, the session IDs, visitor hashes and single raw clicks (they
 * appear counted per day, like on the statistics pages), and API keys themselves (only
 * their visible part).
 */
export interface AccountExport {
  readonly formatVersion: typeof accountExportFormatVersion;
  readonly exportedAt: string;
  readonly account: {
    readonly username: string;
    readonly email: string;
    readonly emailVerifiedAt: string | null;
    readonly createdAt: string;
    readonly pendingEmailChange: {
      readonly newEmail: string;
      readonly stage: EmailChangeStage;
      readonly expiresAt: string;
    } | null;
  };
  /** Oldest first. */
  readonly links: readonly ExportedLink[];
  /** The signed-in devices, as the account page lists them. */
  readonly sessions: readonly ExportedSession[];
  /** Every API key the account created, revoked ones included, oldest first. */
  readonly apiKeys: readonly ExportedApiKey[];
}

export interface DeleteAccountInput {
  readonly password: string;
  /** Typed by hand as a confirmation; compared like a username at sign-in. */
  readonly username: string;
  /** Language of the notice mail. */
  readonly locale: Locale;
}

export type DeleteAccountFieldErrors = Partial<{
  password: readonly 'password.incorrect'[];
  username: readonly 'username.mismatch'[];
}>;

export interface AccountDataServiceOptions {
  readonly data: AccountDataRepository;
  readonly users: Pick<UserRepository, 'findStoredById'>;
  readonly sessions: Pick<SessionService, 'list'>;
  /** The full short URL of a code, as the dashboard shows it. */
  readonly shortUrl: (code: string) => string;
  /** Told about every code of a deleted account, so its redirects stop at once. */
  readonly cache?: LinkCacheInvalidation;
  /**
   * A failing cache does not undo or fail a deletion: the codes are retired either way, and
   * cached redirects expire on their own after a few minutes.
   */
  readonly onCacheError?: (error: unknown) => void;
  readonly argon2Parameters?: Argon2Parameters;
  readonly now?: () => Date;
}

export interface AccountDataService {
  /** Everything about the account, for the owner's download. */
  export(user: AccountUser, currentSessionToken: string | null): Promise<AccountExport>;
  /**
   * Deletes the account for good after checking its password and the typed username, and
   * sends a notice to its address. Throws `ValidationError` with `DeleteAccountFieldErrors`;
   * an account that is already gone counts as a wrong password.
   */
  delete(user: AccountUser, input: DeleteAccountInput): Promise<void>;
}

/** Cache entries removed at the same time; keeps a large account from flooding Valkey. */
const invalidationBatchSize = 50;

/** Taking all data along (export) and deleting the account for good. */
export function createAccountDataService({
  data,
  users,
  sessions,
  shortUrl,
  cache,
  onCacheError = () => undefined,
  argon2Parameters = defaultArgon2Parameters,
  now = () => new Date(),
}: AccountDataServiceOptions): AccountDataService {
  async function invalidate(codes: readonly string[]): Promise<void> {
    if (cache === undefined) {
      return;
    }
    for (let start = 0; start < codes.length; start += invalidationBatchSize) {
      await Promise.all(
        codes.slice(start, start + invalidationBatchSize).map(async (code) => {
          try {
            await cache.invalidate(code);
          } catch (error) {
            onCacheError(error);
          }
        }),
      );
    }
  }

  return {
    async export(user, currentSessionToken) {
      const exportedAt = now();
      const source = await data.readExport(user.id);
      if (source === null) {
        throw new Error('The account to export does not exist');
      }
      const signedIn = await sessions.list(user.id, currentSessionToken);
      const { account, pendingEmailChange } = source;
      return {
        formatVersion: accountExportFormatVersion,
        exportedAt: exportedAt.toISOString(),
        account: {
          username: account.username,
          email: account.email,
          emailVerifiedAt: isoOrNull(account.emailVerifiedAt),
          createdAt: account.createdAt.toISOString(),
          pendingEmailChange:
            pendingEmailChange === null
              ? null
              : {
                  newEmail: pendingEmailChange.newEmail,
                  stage: pendingEmailChange.stage,
                  expiresAt: pendingEmailChange.expiresAt.toISOString(),
                },
        },
        links: source.links.map((link) => ({
          code: link.code,
          shortUrl: shortUrl(link.code),
          isAlias: link.isAlias,
          targetUrl: link.targetUrl,
          title: link.title,
          status: link.status,
          expiresAt: isoOrNull(link.expiresAt),
          blockedAt: isoOrNull(link.blockedAt),
          blockReason: link.blockReason,
          createdAt: link.createdAt.toISOString(),
          updatedAt: link.updatedAt.toISOString(),
          days: link.days.map(exportDay),
        })),
        sessions: signedIn.map((session) => ({
          current: session.current,
          device: session.userAgentLabel,
          createdAt: session.createdAt.toISOString(),
          lastSeenAt: session.lastSeenAt.toISOString(),
        })),
        apiKeys: source.apiKeys.map((key) => ({
          name: key.name,
          prefix: key.prefix,
          scopes: key.scopes,
          createdAt: key.createdAt.toISOString(),
          lastUsedAt: isoOrNull(key.lastUsedAt),
          revokedAt: isoOrNull(key.revokedAt),
        })),
      };
    },

    async delete(user, { password, username, locale }) {
      const stored = await users.findStoredById(user.id);
      // Checked in every case, so a typo in the name does not tell whether the password was
      // right, and both mistakes show at once.
      const passwordValid =
        stored !== null &&
        (await verifyPassword(stored.passwordHash, password, argon2Parameters)).valid;
      const errors: DeleteAccountFieldErrors = {
        ...(passwordValid ? {} : { password: ['password.incorrect'] }),
        ...(normalizeUsername(username) === user.username
          ? {}
          : { username: ['username.mismatch'] }),
      };
      if (errors.password !== undefined || errors.username !== undefined) {
        throw new ValidationError(errors);
      }
      const deleted = await data.deleteAccount(user.id, { locale });
      if (deleted === null) {
        // Deleted by a parallel request in the meantime.
        throw new ValidationError({ password: ['password.incorrect'] });
      }
      await invalidate(deleted.codes);
    },
  };
}

function exportDay(day: ExportedLinkDay): ExportedDay {
  const counts: Record<StatisticsDimension, ExportedCount[]> = {
    referrer: [],
    country: [],
    device_type: [],
    browser: [],
    os: [],
  };
  for (const breakdown of day.breakdowns) {
    counts[breakdown.dimension].push({
      value: breakdown.value === '' ? null : breakdown.value,
      clicks: breakdown.clicks,
    });
  }
  // Most clicks first; on a tie, "unknown" goes last.
  const sorted = (dimension: StatisticsDimension) =>
    counts[dimension].sort(
      (a, b) =>
        b.clicks - a.clicks ||
        Number(a.value === null) - Number(b.value === null) ||
        (a.value ?? '').localeCompare(b.value ?? ''),
    );
  return {
    day: day.day,
    clicks: day.clicks,
    uniqueVisitors: day.uniqueVisitors,
    referrers: sorted('referrer'),
    countries: sorted('country'),
    deviceTypes: sorted('device_type'),
    browsers: sorted('browser'),
    operatingSystems: sorted('os'),
  };
}

function isoOrNull(date: Date | null): string | null {
  return date === null ? null : date.toISOString();
}
