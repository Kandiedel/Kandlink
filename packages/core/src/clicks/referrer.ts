/** Longest valid DNS name. */
const maxHostLength = 253;

/**
 * The host name of a `Referer` header, the only part of it that is stored: paths and
 * queries can hold personal data. `null` for a missing, non-http(s) or invalid referrer.
 */
export function referrerHost(referer: string | null): string | null {
  if (referer === null || !URL.canParse(referer)) {
    return null;
  }
  const url = new URL(referer);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return null;
  }
  const host = url.hostname.replace(/\.$/, '');
  return host === '' || host.length > maxHostLength ? null : host;
}
