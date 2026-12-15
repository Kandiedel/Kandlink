import { eq } from 'drizzle-orm';

import { links } from '../schema/index.ts';

import type { Database } from '../client.ts';
import type { RedirectTargetSource } from '@kandlink/core';

/**
 * The redirect service's read access to links. It selects only the columns the redirect
 * role may read (see `provisionRedirectRole`); any other column would be refused.
 */
export function createRedirectTargetSource(db: Database): RedirectTargetSource {
  return {
    async findByCode(code) {
      const [row] = await db
        .select({
          id: links.id,
          targetUrl: links.targetUrl,
          status: links.status,
          expiresAt: links.expiresAt,
          blockedAt: links.blockedAt,
        })
        .from(links)
        .where(eq(links.code, code))
        .limit(1);
      return row ?? null;
    },
  };
}
