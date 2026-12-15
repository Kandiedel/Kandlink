import { createHash } from 'node:crypto';

import { readCookie } from '@kandlink/i18n';
import { createContext, redirect } from 'react-router';

import { siteConfig } from './config.server.ts';
import { requestError } from './request-error.server.ts';

import type {
  AbuseReportService,
  BlockedDomainService,
  AccountDataService,
  AccountService,
  ApiKeyService,
  AccountUser,
  EmailChangeService,
  EmailVerificationService,
  LinkService,
  LinkModerationService,
  LinkStatisticsService,
  PasswordResetService,
  SessionService,
} from '@kandlink/core';
import type { MiddlewareFunction, RouterContextProvider } from 'react-router';

/** The account and link services, provided by the app server, which owns the database. */
export interface AuthServices {
  readonly accounts: AccountService;
  readonly accountData: AccountDataService;
  readonly apiKeys: ApiKeyService;
  readonly sessions: SessionService;
  readonly emailVerification: EmailVerificationService;
  readonly passwordReset: PasswordResetService;
  readonly emailChange: EmailChangeService;
  readonly links: LinkService;
  readonly statistics: LinkStatisticsService;
  readonly moderation: LinkModerationService;
  readonly reports: AbuseReportService;
  readonly domains: BlockedDomainService;
}

/** `null` when the app runs without its server, e.g. in tests without a database. */
export const authServicesContext = createContext<AuthServices | null>(null);

export interface CurrentSession {
  readonly token: string;
  readonly user: AccountUser;
  readonly expiresAt: Date;
}

/** The signed-in visitor of this request, or `null`. */
export const currentSessionContext = createContext<CurrentSession | null>(null);

/** The token the visitor's cookie carried, valid or not; ended at sign-in (rotation). */
const presentedTokenContext = createContext<string | null>(null);

const https = new URL(siteConfig.origins.app).protocol === 'https:';

/**
 * Like the CSRF cookie: `__Host-` binds the cookie to this exact host over https, so no
 * subdomain can set or overwrite it. Local http development uses the plain name.
 */
export const sessionCookieName = https ? '__Host-session' : 'session';

/** Persistent until the absolute end of the session; the server enforces idle expiry. */
export function serializeSessionCookie(token: string, expiresAt: Date): string {
  return `${sessionCookieName}=${token}; Path=/; Expires=${expiresAt.toUTCString()}; HttpOnly; SameSite=Lax${https ? '; Secure' : ''}`;
}

export function expiredSessionCookie(): string {
  return `${sessionCookieName}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${https ? '; Secure' : ''}`;
}

/**
 * Resolves the session cookie for every request. Unknown or expired sessions are treated as
 * signed out, and their cookie is removed.
 */
export const sessionMiddleware: MiddlewareFunction<Response> = async (
  { request, context },
  next,
) => {
  const token = readCookie(request.headers.get('cookie'), sessionCookieName) ?? null;
  context.set(presentedTokenContext, token);
  const services = context.get(authServicesContext);
  if (services === null || token === null) {
    return next();
  }
  const session = await services.sessions.resume(token);
  context.set(currentSessionContext, session === null ? null : { token, ...session });
  const response = await next();
  if (session === null && !setsSessionCookie(response)) {
    response.headers.append('Set-Cookie', expiredSessionCookie());
  }
  return response;
};

function setsSessionCookie(response: Response): boolean {
  return response.headers
    .getSetCookie()
    .some((cookie) => cookie.startsWith(`${sessionCookieName}=`));
}

export function currentUser(context: Readonly<RouterContextProvider>): AccountUser | null {
  return context.get(currentSessionContext)?.user ?? null;
}

/** The token of the signed-in visitor's session, to tell it apart in the list of devices. */
export function currentSessionToken(context: Readonly<RouterContextProvider>): string | null {
  return context.get(currentSessionContext)?.token ?? null;
}

/** The token to end when a new session starts, so a planted cookie never gains access. */
export function presentedSessionToken(context: Readonly<RouterContextProvider>): string | null {
  return context.get(presentedTokenContext);
}

/**
 * Binds values (CSRF tokens) to the current session without exposing the session token:
 * a digest of it, or the empty string for visitors who are not signed in.
 */
export function sessionBinding(context: Readonly<RouterContextProvider>): string {
  const session = context.get(currentSessionContext);
  return session === null ? '' : createHash('sha256').update(session.token).digest('base64url');
}

/** Sign-up and sign-in need the database; without it they answer 503. */
export function requireAuthServices(
  request: Request,
  context: Readonly<RouterContextProvider>,
): AuthServices {
  const services = context.get(authServicesContext);
  if (services === null) {
    throw requestError(request, 503);
  }
  return services;
}

/** Pages behind sign-in: visitors without a session are sent to the sign-in page. */
export function requireUser(
  request: Request,
  context: Readonly<RouterContextProvider>,
): AccountUser {
  const user = currentUser(context);
  if (user === null) {
    const { pathname, search } = new URL(request.url);
    const target = `${pathname}${search}`;
    throw redirect(
      target === '/'
        ? '/login'
        : `/login?${new URLSearchParams({ redirectTo: target }).toString()}`,
    );
  }
  return user;
}

/** Sign-in and sign-up pages send visitors who are already signed in to the app. */
export function redirectSignedIn(context: Readonly<RouterContextProvider>): void {
  if (currentUser(context) !== null) {
    throw redirect('/');
  }
}
