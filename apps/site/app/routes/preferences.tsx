import { redirect } from 'react-router';

import { parsePreferenceChange } from '../lib/preferences.server.ts';
import { requestError } from '../lib/request-error.server.ts';

import type { Route } from './+types/preferences';

/** There is no preferences page; the switchers live on other pages and post here. */
export function loader() {
  return redirect('/');
}

/**
 * Stores a language or theme choice and returns to the page it came from. 303 turns the
 * POST into a GET, so reloading the page does not resubmit the form. Invalid submissions
 * (only possible by tampering with the form) get the 400 error page.
 */
export async function action({ request }: Route.ActionArgs) {
  const change = parsePreferenceChange(await request.formData());
  if (change === undefined) {
    throw requestError(request, 400);
  }
  return redirect(change.returnTo, { status: 303, headers: { 'Set-Cookie': change.setCookie } });
}

/**
 * Never rendered: the loader and the action always redirect or throw. A default export makes
 * this a page route, so a failed submission without JavaScript shows the error page.
 */
export default function Preferences() {
  return null;
}
