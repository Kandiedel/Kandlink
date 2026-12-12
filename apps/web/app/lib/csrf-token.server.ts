import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** 32 random bytes or an HMAC-SHA256 digest, both encoded as unpadded base64url. */
const base64Url256Pattern = /^[\w-]{43}$/;

/** Separates CSRF tokens from any other value ever signed with the same key. */
const tokenPurpose = 'csrf-token-v1';

const safeMethods: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Requests with these methods never change state and are not checked. */
export function isSafeMethod(method: string): boolean {
  return safeMethods.has(method.toUpperCase());
}

/** A fresh random seed for the CSRF cookie. */
export function createCsrfSeed(): string {
  return randomBytes(32).toString('base64url');
}

export function isCsrfSeed(value: string | undefined): value is string {
  return value !== undefined && base64Url256Pattern.test(value);
}

/**
 * The token for a seed: an HMAC with the server secret. Knowing a seed is not enough to
 * produce a valid token, so a cookie planted by someone else cannot be paired with a
 * self-made token. `sessionBinding` ties the token to the signed-in session (empty when
 * signed out): a token from before sign-in, or from another account, is not accepted.
 */
export function createCsrfToken(secret: string, seed: string, sessionBinding: string): string {
  return createHmac('sha256', secret)
    .update(`${tokenPurpose}:${seed}:${sessionBinding}`)
    .digest('base64url');
}

/** Compares in constant time, so the response time does not reveal the expected token. */
export function verifyCsrfToken(
  secret: string,
  seed: string,
  sessionBinding: string,
  token: unknown,
): boolean {
  if (typeof token !== 'string' || !base64Url256Pattern.test(token)) {
    return false;
  }
  const expected = createCsrfToken(secret, seed, sessionBinding);
  return timingSafeEqual(Buffer.from(expected), Buffer.from(token));
}

export type OriginCheckResult = 'ok' | 'cross-origin-fetch' | 'foreign-origin';

/**
 * First layer: the browser's own statement about where a request comes from.
 * `Sec-Fetch-Site` must be `same-origin` and `Origin` must be the app's origin. Browsers
 * send at least one of them on every POST; when both are missing (non-browser clients),
 * the token check alone decides.
 */
export function checkRequestOrigin(headers: Headers, appOrigin: string): OriginCheckResult {
  const fetchSite = headers.get('sec-fetch-site');
  if (fetchSite !== null && fetchSite !== 'same-origin') {
    return 'cross-origin-fetch';
  }
  const origin = headers.get('origin');
  if (origin !== null && origin !== appOrigin) {
    return 'foreign-origin';
  }
  return 'ok';
}

/**
 * The `__Host-` prefix makes the browser reject the cookie unless it is Secure, host-only
 * and set for `/`, so no subdomain can overwrite it. Browsers only accept the prefix over
 * https, so local http development uses the plain name.
 */
export function csrfCookieName(https: boolean): string {
  return https ? '__Host-csrf' : 'csrf';
}

/** A browser-session cookie that holds the seed; scripts cannot read it. */
export function serializeCsrfCookie(seed: string, https: boolean): string {
  if (!isCsrfSeed(seed)) {
    throw new TypeError('Invalid CSRF seed');
  }
  const secure = https ? '; Secure' : '';
  return `${csrfCookieName(https)}=${seed}; Path=/; HttpOnly; SameSite=Lax${secure}`;
}
