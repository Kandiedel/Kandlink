import { randomBytes } from 'node:crypto';

export interface SecurityHeaderOptions {
  /** Fresh for every response; 128 random bits, as CSP Level 3 recommends. */
  readonly nonce: string;
  /** `true` when the app is served over https: enables HSTS and `upgrade-insecure-requests`. */
  readonly https: boolean;
  /**
   * `true` under the Vite dev server only. Vite injects styles as `<style>` elements and
   * talks to the browser over a WebSocket for hot reloading; production never needs either.
   */
  readonly development: boolean;
  /**
   * Origins outside the app that its forms may submit to, e.g. the web app's origin for a
   * form on the product website. Empty by default: forms post to the app itself only.
   */
  readonly formActions?: readonly string[] | undefined;
}

export function createNonce(): string {
  return randomBytes(16).toString('base64');
}

/**
 * A strict policy: only same-origin resources, scripts only with the request's nonce, no
 * inline styles, no plugins, no framing and no form targets but the app itself and the
 * origins listed in `formActions`.
 */
export function contentSecurityPolicy({
  nonce,
  https,
  development,
  formActions = [],
}: SecurityHeaderOptions): string {
  const directives: Record<string, readonly string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", `'nonce-${nonce}'`],
    'style-src': development ? ["'self'", "'unsafe-inline'"] : ["'self'"],
    'img-src': ["'self'", 'data:'],
    'font-src': ["'self'"],
    'connect-src': development ? ["'self'", 'ws:'] : ["'self'"],
    'manifest-src': ["'self'"],
    'form-action': ["'self'", ...formActions.map(formActionSource)],
    'frame-ancestors': ["'none'"],
    'base-uri': ["'none'"],
    'object-src': ["'none'"],
    ...(https ? { 'upgrade-insecure-requests': [] } : {}),
  };
  return Object.entries(directives)
    .map(([name, sources]) => [name, ...sources].join(' '))
    .join('; ');
}

/**
 * A form target must be a bare origin: a path or a wildcard would widen the policy beyond
 * what the caller meant, and a stray `;` or space could add directives.
 */
function formActionSource(origin: string): string {
  const url = new URL(origin);
  // WHATWG URLs accept `*` in host names, but in a CSP source it is a wildcard.
  const plainHost = /^[a-z0-9.:[\]-]+$/.test(url.host);
  if (!/^https?:$/.test(url.protocol) || url.origin !== origin || !plainHost) {
    throw new TypeError('formActions must contain http(s) origins without a path');
  }
  return url.origin;
}

/** Browser features the app never uses; denying them limits what injected code could do. */
const deniedFeatures = [
  'accelerometer',
  'autoplay',
  'camera',
  'display-capture',
  'geolocation',
  'gyroscope',
  'magnetometer',
  'microphone',
  'payment',
  'usb',
];

/**
 * Policy for everything that is not rendered by the app (static files, plain error
 * responses): nothing may load, run or frame it. Images, fonts and scripts used by a page
 * are governed by the page's policy, not by this one.
 */
export const resourceContentSecurityPolicy =
  "default-src 'none'; frame-ancestors 'none'; base-uri 'none'";

/** Sets the security headers on a response rendered by the app. */
export function applySecurityHeaders(headers: Headers, options: SecurityHeaderOptions): void {
  headers.set('Content-Security-Policy', contentSecurityPolicy(options));
  applyBaseSecurityHeaders(headers, options);
}

/** Headers that every response gets, whatever produced it. */
export function applyBaseSecurityHeaders(
  headers: Headers,
  { https }: Pick<SecurityHeaderOptions, 'https'>,
): void {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  // Links to target URLs must not reveal app paths such as /links/<code>.
  headers.set('Referrer-Policy', 'same-origin');
  headers.set('Permissions-Policy', deniedFeatures.map((feature) => `${feature}=()`).join(', '));
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  if (https) {
    // Two years, all subdomains, ready for the HSTS preload list (hstspreload.org).
    headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  }
}
