import { sql } from 'drizzle-orm';
import { check, index, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { linkBlockReason, links } from './links.ts';
import { createdAt, primaryId } from './types.ts';
import { users } from './users.ts';

export const abuseReportStatus = pgEnum('abuse_report_status', ['open', 'resolved']);

export const abuseReportDescriptionMaxLength = 1000;

/**
 * Reports about links that break the rules, sent through the public form. Only reports
 * about an existing link are stored. They hold nothing about the person who reported: no
 * account, no address, no IP. Rows outlive the link (`link_id` becomes `null`, the code
 * stays) and the admin who resolved them.
 */
export const abuseReports = pgTable(
  'abuse_reports',
  {
    id: primaryId(),
    linkId: uuid().references(() => links.id, { onDelete: 'set null' }),
    code: text().notNull(),
    /** The same categories an admin blocks a link for. */
    category: linkBlockReason().notNull(),
    /** What the reporter wrote; only admins see it. */
    description: text(),
    status: abuseReportStatus().notNull().default('open'),
    createdAt: createdAt(),
    resolvedAt: timestamp({ withTimezone: true }),
    resolvedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
  },
  (table) => [
    check(
      'abuse_reports_description_length',
      sql`char_length(${table.description}) <= ${sql.raw(String(abuseReportDescriptionMaxLength))}`,
    ),
    check(
      'abuse_reports_resolved_at_when_resolved',
      sql`(${table.status} = 'resolved') = (${table.resolvedAt} IS NOT NULL)`,
    ),
    check(
      'abuse_reports_resolved_by_only_when_resolved',
      sql`${table.status} = 'resolved' OR ${table.resolvedBy} IS NULL`,
    ),
    index('abuse_reports_status_created_at_idx').on(table.status, table.createdAt.desc()),
    index('abuse_reports_link_id_idx').on(table.linkId),
  ],
);
