import { sql } from 'drizzle-orm';

import type { Database } from '../client.ts';
import type { ClickWriter } from '@kandlink/core';

/**
 * The redirect service's write access to clicks: one statement per batch. Rows are passed
 * as arrays and unnested, so a batch of any size is a single round trip with a fixed number
 * of parameters. Clicks of links deleted since the redirect are skipped instead of failing
 * the whole batch on the foreign key.
 */
export function createClickWriter(db: Database): ClickWriter {
  return {
    async insertMany(clicks) {
      if (clicks.length === 0) {
        return 0;
      }
      const result = await db.execute(sql`
        INSERT INTO clicks
          (link_id, clicked_at, referrer_host, country, device_type, browser, os, visitor_hash)
        SELECT c.link_id, c.clicked_at, c.referrer_host, c.country, c.device_type, c.browser,
               c.os, c.visitor_hash
          FROM unnest(
            ${sql.param(clicks.map((click) => click.linkId))}::uuid[],
            ${sql.param(clicks.map((click) => click.clickedAt.toISOString()))}::timestamptz[],
            ${sql.param(clicks.map((click) => click.referrerHost))}::text[],
            ${sql.param(clicks.map((click) => click.country))}::text[],
            ${sql.param(clicks.map((click) => click.deviceType))}::device_type[],
            ${sql.param(clicks.map((click) => click.browser))}::text[],
            ${sql.param(clicks.map((click) => click.os))}::text[],
            ${sql.param(clicks.map((click) => Buffer.from(click.visitorHash)))}::bytea[]
          ) AS c (link_id, clicked_at, referrer_host, country, device_type, browser, os,
                  visitor_hash)
         WHERE EXISTS (SELECT 1 FROM links WHERE links.id = c.link_id)
      `);
      return result.rowCount ?? 0;
    },
  };
}
