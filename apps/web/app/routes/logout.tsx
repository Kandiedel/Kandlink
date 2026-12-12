import { redirect } from 'react-router';

import { logger } from '../lib/logger.server.ts';
import {
  authServicesContext,
  currentSessionContext,
  expiredSessionCookie,
} from '../lib/session.server.ts';

import type { Route } from './+types/logout';

/** Signing out changes state, so it only works as a POST (with the CSRF token). */
export function loader() {
  return redirect('/');
}

/** Deletes the session on the server and removes the cookie. */
export async function action({ context }: Route.ActionArgs) {
  const session = context.get(currentSessionContext);
  const services = context.get(authServicesContext);
  if (session !== null && services !== null) {
    await services.sessions.end(session.token);
    logger.info({ userId: session.user.id }, 'Signed out');
  }
  return redirect('/login', {
    status: 303,
    headers: { 'Set-Cookie': expiredSessionCookie() },
  });
}

/** Never rendered: the loader and the action always redirect. */
export default function Logout() {
  return null;
}
