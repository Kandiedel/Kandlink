import { redirect } from 'react-router';

import { parsePreferenceChange } from '../lib/preferences.server.ts';

import type { Route } from './+types/preferences';

/**
 * Stores a language or theme choice and returns to the page it came from. 303 turns the
 * POST into a GET, so reloading the page does not resubmit the form.
 */
export async function action({ request }: Route.ActionArgs) {
  const change = parsePreferenceChange(await request.formData());
  if (change === undefined) {
    return new Response(null, { status: 400 });
  }
  return redirect(change.returnTo, { status: 303, headers: { 'Set-Cookie': change.setCookie } });
}
