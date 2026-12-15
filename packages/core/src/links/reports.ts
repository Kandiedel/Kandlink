import { defaultLocale } from '@kandlink/i18n';

import { ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { isShortCode } from './codes.ts';
import { linkBlockReasons } from './ports.ts';

import type { AccountUser } from '../accounts/ports.ts';
import type { MailPreparers, MailQueue } from '../mail/ports.ts';
import type { LinkBlockReason } from './ports.ts';

/**
 * Reports about links that break the rules: anyone may send one through the public form,
 * only admins read them. A report holds nothing about the person who sent it.
 */

export const abuseReportDescriptionMaxLength = 1000;
export const abuseReportPageSize = 25;

/** The categories of a report are the reasons an admin blocks a link for. */
export const abuseReportCategories = linkBlockReasons;
export type AbuseReportCategory = LinkBlockReason;

export const abuseReportStatuses = ['open', 'resolved'] as const;
export type AbuseReportStatus = (typeof abuseReportStatuses)[number];

export type AbuseReportLinkError = 'link.required' | 'link.invalid';
export type AbuseReportCategoryError = 'category.required';
export type AbuseReportDescriptionError = 'description.tooLong';

export interface AbuseReportInput {
  /** The short code taken from what the reporter entered; `''` when nothing was entered. */
  readonly code: string;
  /** Unchecked form input; must be one of `abuseReportCategories`. */
  readonly category: string;
  readonly description: string;
}

export interface NewAbuseReport {
  readonly code: string;
  readonly category: AbuseReportCategory;
  readonly description: string | null;
  readonly at: Date;
}

export interface AbuseReport {
  readonly id: string;
  /** `null` once the link is deleted; the code stays. */
  readonly linkId: string | null;
  readonly code: string;
  readonly category: AbuseReportCategory;
  readonly description: string | null;
  readonly status: AbuseReportStatus;
  readonly createdAt: Date;
  readonly resolvedAt: Date | null;
  /** `null` while open, and once the admin's account is gone. */
  readonly resolvedByUsername: string | null;
  /** Whether the link is blocked now; `null` when it is deleted. */
  readonly linkBlocked: boolean | null;
}

export interface AbuseReportPage {
  readonly reports: readonly AbuseReport[];
  readonly total: number;
}

/** Storage for reports; `@kandlink/db` implements it with PostgreSQL. */
export interface AbuseReportRepository {
  /**
   * Stores the report for the link with this code. `null` when there is no such link: then
   * nothing is stored.
   */
  add(report: NewAbuseReport): Promise<{ readonly id: string } | null>;
  find(id: string): Promise<AbuseReport | null>;
  /** Newest first. */
  list(query: {
    readonly status: AbuseReportStatus;
    readonly limit: number;
    readonly offset: number;
  }): Promise<AbuseReportPage>;
  /** `unchanged` when the report is resolved already. */
  resolve(change: {
    readonly id: string;
    readonly adminId: string;
    readonly at: Date;
  }): Promise<'resolved' | 'unchanged' | 'notFound'>;
}

export interface AbuseReportListQuery {
  readonly status: AbuseReportStatus;
  /** From 1. */
  readonly page: number;
}

export interface AbuseReportService {
  /**
   * Takes a checked report from the public form. A code without a link is accepted without
   * storing anything, so the form does not tell which codes exist: the answer is `ignored`,
   * which only goes to the log.
   */
  submit(report: CheckedAbuseReport): Promise<'stored' | 'ignored'>;
  /** Throws `ForbiddenError` for anyone but an admin. */
  list(admin: AccountUser, query: AbuseReportListQuery): Promise<AbuseReportPage>;
  /**
   * Marks the report as dealt with. Resolving a resolved report changes nothing. Throws
   * `ForbiddenError` for anyone but an admin and `NotFoundError` for an unknown report.
   */
  resolve(admin: AccountUser, id: string): Promise<void>;
}

export interface AbuseReportServiceOptions {
  readonly reports: AbuseReportRepository;
  readonly mail: MailQueue;
  /** Whether the operators get a mail about every stored report (`ABUSE_REPORT_EMAIL`). */
  readonly notifyOperators: boolean;
  readonly now?: () => Date;
}

function isCategory(value: string): value is AbuseReportCategory {
  return abuseReportCategories.some((category) => category === value);
}

/** A report that passed `checkAbuseReport`. */
export interface CheckedAbuseReport {
  readonly code: string;
  readonly category: AbuseReportCategory;
  readonly description: string | null;
}

/**
 * Checks the form input before anything else happens, so a typo costs no rate limit. Throws
 * `ValidationError`; the description is trimmed, and empty becomes `null`.
 */
export function checkAbuseReport({
  code,
  category,
  description,
}: AbuseReportInput): CheckedAbuseReport {
  const errors: {
    link?: AbuseReportLinkError[];
    category?: AbuseReportCategoryError[];
    description?: AbuseReportDescriptionError[];
  } = {};
  if (code === '') {
    errors.link = ['link.required'];
  } else if (!isShortCode(code)) {
    errors.link = ['link.invalid'];
  }
  const checkedCategory = isCategory(category) ? category : null;
  if (checkedCategory === null) {
    errors.category = ['category.required'];
  }
  const trimmed = description.trim();
  // eslint-disable-next-line @typescript-eslint/no-misused-spread -- code points are what a reader counts
  if ([...trimmed].length > abuseReportDescriptionMaxLength) {
    errors.description = ['description.tooLong'];
  }
  if (checkedCategory === null || Object.keys(errors).length > 0) {
    throw new ValidationError(errors);
  }
  return { code, category: checkedCategory, description: trimmed === '' ? null : trimmed };
}

function requireAdmin(user: AccountUser): void {
  if (user.role !== 'admin') {
    throw new ForbiddenError();
  }
}

export function createAbuseReportService({
  reports,
  mail,
  notifyOperators,
  now = () => new Date(),
}: AbuseReportServiceOptions): AbuseReportService {
  return {
    async submit(report) {
      const stored = await reports.add({ ...report, at: now() });
      if (stored === null) {
        return 'ignored';
      }
      if (notifyOperators) {
        // Read by the operators of this installation; written in the default language.
        await mail.enqueue({
          kind: 'abuse_report',
          userId: null,
          locale: defaultLocale,
          abuseReportId: stored.id,
        });
      }
      return 'stored';
    },

    async list(admin, { status, page }) {
      requireAdmin(admin);
      const current = Number.isInteger(page) && page > 0 ? page : 1;
      return reports.list({
        status,
        limit: abuseReportPageSize,
        offset: (current - 1) * abuseReportPageSize,
      });
    },

    async resolve(admin, id) {
      requireAdmin(admin);
      const result = await reports.resolve({ id, adminId: admin.id, at: now() });
      if (result === 'notFound') {
        throw new NotFoundError('abuseReport');
      }
    },
  };
}

export interface AbuseReportMailOptions {
  readonly reports: Pick<AbuseReportRepository, 'find'>;
  /** The short link as people read it, e.g. `short.example/abc1234`. */
  readonly shortLinkText: (code: string) => string;
  /** The list of open reports in the admin area. */
  readonly reportsUrl: string;
}

/**
 * The mail to the operators about a new report. It reads the report when it is sent: a
 * report that is gone or already dealt with needs no mail.
 */
export function createAbuseReportMail({
  reports,
  shortLinkText,
  reportsUrl,
}: AbuseReportMailOptions): Pick<MailPreparers, 'abuse_report'> {
  return {
    async abuse_report(mail) {
      const report = await reports.find(mail.abuseReportId);
      if (report === null) {
        return null;
      }
      if (report.status !== 'open') {
        return null;
      }
      return {
        kind: 'abuse_report',
        shortLink: shortLinkText(report.code),
        category: report.category,
        reportsUrl,
      };
    },
  };
}
