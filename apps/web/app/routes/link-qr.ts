import { getTranslator, resolvePreferences } from '@kandlink/i18n';

import { linkErrorResponse, toLinkView } from '../lib/links.server.ts';
import { qrCodeSvg } from '../lib/qr-code.server.ts';
import { requireAuthServices, requireUser } from '../lib/session.server.ts';

import type { Route } from './+types/link-qr';

/**
 * The QR code of a link as SVG, for its owner only: other users' links and unknown IDs get
 * the same 404. `?download=1` asks the browser to save the file instead of showing it. The
 * code encodes the short link, never the long one, so it keeps working after an edit.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const link = toLinkView(
    await services.links.get(user, params.id).catch((error: unknown) => {
      throw linkErrorResponse(request, error);
    }),
  );
  const { t } = getTranslator(resolvePreferences(request.headers).locale);
  const download = new URL(request.url).searchParams.get('download') === '1';
  // Codes are letters, digits and hyphens only, so the file name needs no escaping.
  const fileName = `${link.code}-qr.svg`;
  return new Response(qrCodeSvg(link.shortUrl, t('links.qr.alt', { short: link.shortText })), {
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${fileName}"`,
      // Private: only its owner may see it. Revalidated, because the link can be deleted.
      'Cache-Control': 'private, no-cache',
    },
  });
}
