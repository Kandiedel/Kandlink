import { resolvePreferences } from '@kandlink/i18n';
import { redirect } from 'react-router';

import { requireAuthServices, requireUser } from '../lib/session.server.ts';

import type { Route } from './+types/verify-email-resend';

/** Only the form on the start page posts here. */
export function loader() {
  return redirect('/');
}

/**
 * Queues a new confirmation link for the signed-in account, in the language of the page.
 * The answer is always the same; mails over the per-recipient limit are dropped silently.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  await services.emailVerification.request(user, resolvePreferences(request.headers).locale);
  return redirect('/?verification=sent', { status: 303 });
}
