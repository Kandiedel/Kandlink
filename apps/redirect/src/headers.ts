/** Browser features no page of this service uses; denying them limits injected code. */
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
 * The error pages load only their stylesheet, fonts and favicon from this host. No script
 * runs, no form exists and nothing may frame them.
 */
export const pageContentSecurityPolicy = [
  "default-src 'none'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** For redirects, assets and plain responses: nothing may load, run or frame them. */
export const resourceContentSecurityPolicy =
  "default-src 'none'; frame-ancestors 'none'; base-uri 'none'";

/**
 * Headers every response gets. No `Referrer-Policy` here: on a redirect it would replace
 * the policy of the page that holds the short link, and that page's choice should decide
 * what the target sees. The error pages set their own.
 */
export function baseHeaders(https: boolean): Record<string, string> {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': deniedFeatures.map((feature) => `${feature}=()`).join(', '),
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    ...(https
      ? // Two years, all subdomains, ready for the HSTS preload list (hstspreload.org).
        { 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload' }
      : {}),
  };
}
