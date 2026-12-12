import { z } from 'zod';

import { normalizePassword } from './password.ts';

/**
 * Rules for the values a person chooses at sign-up. Each check returns error codes (not
 * messages); the UI translates them. Codes are stable identifiers, so the web app can map
 * them to typed translation keys.
 */

export const emailMaxLength = 254;
export const usernamePattern = /^[a-z0-9_-]{3,30}$/;
export const passwordMinLength = 12;
/** Argon2 accepts any length; the cap only stops oversized inputs from wasting CPU time. */
export const passwordMaxLength = 256;

/**
 * Names that could be mistaken for the service itself or collide with paths and subdomains.
 * Brand names come from the site config and are added by the caller (`extraReserved`).
 */
export const reservedUsernames: ReadonlySet<string> = new Set([
  'abuse',
  'about',
  'account',
  'accounts',
  'admin',
  'administrator',
  'api',
  'app',
  'assets',
  'auth',
  'billing',
  'blog',
  'contact',
  'dashboard',
  'delete',
  'docs',
  'edit',
  'help',
  'imprint',
  'info',
  'legal',
  'links',
  'login',
  'logout',
  'mail',
  'me',
  'new',
  'no-reply',
  'noreply',
  'null',
  'owner',
  'postmaster',
  'privacy',
  'register',
  'root',
  'security',
  'settings',
  'signin',
  'signout',
  'signup',
  'static',
  'stats',
  'status',
  'support',
  'system',
  'terms',
  'undefined',
  'user',
  'users',
  'webmaster',
  'www',
]);

export type EmailError = 'email.invalid';
export type UsernameError = 'username.invalid' | 'username.reserved' | 'username.taken';
export type PasswordError = 'password.tooShort' | 'password.tooLong' | 'password.breached';

const emailSchema = z.email().max(emailMaxLength);

/**
 * Trims surrounding whitespace; the address is otherwise kept as entered. Uniqueness is
 * case-insensitive in the database (`citext`).
 */
export function normalizeEmail(email: string): string {
  return email.trim();
}

export function checkEmail(email: string): EmailError | undefined {
  return emailSchema.safeParse(email).success ? undefined : 'email.invalid';
}

/** Usernames are stored in lower case, so `Finn` and `finn` are the same name. */
export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function checkUsername(
  username: string,
  extraReserved: ReadonlySet<string> = new Set(),
): Exclude<UsernameError, 'username.taken'> | undefined {
  if (!usernamePattern.test(username)) {
    return 'username.invalid';
  }
  if (reservedUsernames.has(username) || extraReserved.has(username)) {
    return 'username.reserved';
  }
  return undefined;
}

/**
 * Length in Unicode code points after normalization, as NIST SP 800-63B counts characters,
 * so a precomposed "ä" counts once. Not grapheme clusters: those depend on the Unicode
 * version of the runtime, and a limit must not change between Node.js releases.
 */
export function checkPasswordLength(
  password: string,
): Exclude<PasswordError, 'password.breached'> | undefined {
  // eslint-disable-next-line @typescript-eslint/no-misused-spread -- because code points are the unit we count, see above
  const length = [...normalizePassword(password)].length;
  if (length < passwordMinLength) {
    return 'password.tooShort';
  }
  if (length > passwordMaxLength) {
    return 'password.tooLong';
  }
  return undefined;
}

/**
 * Login identifiers are an email address or a username. Usernames cannot contain `@`, so
 * the presence of one decides which it is.
 */
export function parseLoginIdentifier(
  identifier: string,
): { readonly email: string } | { readonly username: string } {
  return identifier.includes('@')
    ? { email: normalizeEmail(identifier) }
    : { username: normalizeUsername(identifier) };
}
