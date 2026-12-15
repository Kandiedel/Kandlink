import { redirect } from 'react-router';

import { siteConfig } from '../lib/config.server.ts';
import { logger } from '../lib/logger.server.ts';
import { enforceRateLimit, rateLimitRules } from '../lib/rate-limit.server.ts';
import { currentSessionToken, requireAuthServices, requireUser } from '../lib/session.server.ts';

import type { Route } from './+types/account-export';

/** The download is a POST (with the CSRF token); a plain visit goes to the account page. */
export function loader() {
  return redirect('/account');
}

/**
 * Sends everything stored about the signed-in account as a JSON file (see
 * `AccountDataService.export`). The form posts here as a full page request, so the browser
 * saves the file and the account page stays where it is.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  await enforceRateLimit({ request, context }, rateLimitRules.dataExportAccount, user.id);

  const exported = await services.accountData.export(user, currentSessionToken(context));
  logger.info({ userId: user.id, links: exported.links.length }, 'Account data exported');
  return new Response(`${JSON.stringify(exported, null, 2)}\n`, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${exportFileName(exported.exportedAt)}"`,
      // Personal data: never kept by a browser or proxy cache.
      'Cache-Control': 'no-store',
    },
  });
}

/** E.g. `brand-data-2026-12-15.json`: the brand as a plain file name, and the UTC day. */
function exportFileName(exportedAt: string): string {
  const brand = siteConfig.brand.name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-');
  return `${brand}-data-${exportedAt.slice(0, 10)}.json`;
}
