import { resolvePreferences } from '@kandlink/i18n';
import { data } from 'react-router';

import { siteConfig } from './config.server.ts';

/**
 * The response to throw when a request is refused (400, 403, 429, ...). A refusal in a
 * middleware or an action skips the root loader, so the response carries what the error page
 * would otherwise take from it: the visitor's language and theme, and the brand name for the
 * header. Nothing about the request or the reason is included.
 */
export function requestError(request: Request, status: number) {
  return data(
    { ...resolvePreferences(request.headers), brandName: siteConfig.brand.name },
    { status },
  );
}
