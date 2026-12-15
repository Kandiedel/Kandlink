/**
 * Rules for the address a short link points to. The server never requests this address
 * (no SSRF surface); it only checks its form and where it points.
 */

export const targetUrlMaxLength = 2048;

export type TargetUrlError =
  | 'targetUrl.required'
  | 'targetUrl.invalid'
  | 'targetUrl.scheme'
  | 'targetUrl.credentials'
  | 'targetUrl.tooLong'
  | 'targetUrl.ownDomain'
  | 'targetUrl.blocked';

export interface TargetUrlPolicy {
  /** Host names of this installation; links to them or their subdomains could loop. */
  readonly ownHostnames: readonly string[];
  /** Host names nobody may link to, each including its subdomains. */
  readonly blockedDomains: readonly string[];
}

export type TargetUrlResult =
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly error: TargetUrlError };

/** A name of at least two labels whose last label (the TLD) is not all digits. */
export const publicHostnamePattern =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

/** Addresses typed without a scheme ("example.com/page") are taken as https. */
const schemePattern = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Validates and normalizes a target address. The result is the address as the `URL`
 * parser writes it (lower-case host, punycode, encoded path), which is what is stored and
 * what the redirect sends.
 */
export function checkTargetUrl(input: string, policy: TargetUrlPolicy): TargetUrlResult {
  const trimmed = input.trim();
  if (trimmed === '') {
    return { ok: false, error: 'targetUrl.required' };
  }
  // Checked on the input as well, so a huge value is never parsed.
  if (trimmed.length > targetUrlMaxLength) {
    return { ok: false, error: 'targetUrl.tooLong' };
  }
  const withScheme = schemePattern.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return { ok: false, error: 'targetUrl.invalid' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, error: 'targetUrl.scheme' };
  }
  if (url.username !== '' || url.password !== '') {
    // "https://bank.example@evil.example" hides the real host from the reader.
    return { ok: false, error: 'targetUrl.credentials' };
  }
  const hostname = url.hostname.replace(/\.$/, '');
  // IP addresses and single names ("localhost", "intranet") are no public web addresses.
  if (!publicHostnamePattern.test(hostname)) {
    return { ok: false, error: 'targetUrl.invalid' };
  }
  if (url.href.length > targetUrlMaxLength) {
    return { ok: false, error: 'targetUrl.tooLong' };
  }
  if (matchesAny(hostname, policy.ownHostnames)) {
    return { ok: false, error: 'targetUrl.ownDomain' };
  }
  if (matchesAny(hostname, policy.blockedDomains)) {
    return { ok: false, error: 'targetUrl.blocked' };
  }
  return { ok: true, url: url.href };
}

/** Whether `hostname` is one of `domains` or a subdomain of one. */
export function matchesAny(hostname: string, domains: readonly string[]): boolean {
  return domains.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
}
