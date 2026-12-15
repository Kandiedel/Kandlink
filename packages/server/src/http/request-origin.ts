export type OriginCheckResult = 'ok' | 'cross-origin-fetch' | 'foreign-origin' | 'missing-origin';

export interface OriginCheckOptions {
  /**
   * `true` refuses requests that carry neither `Sec-Fetch-Site` nor `Origin`. Browsers send
   * at least one of them on every POST, so only non-browser clients lack both. Apps with a
   * second line of defence (a CSRF token) can leave such requests to it; apps without one
   * must refuse them.
   */
  readonly requireHeaders?: boolean;
}

/**
 * The browser's own statement about where a request comes from. `Sec-Fetch-Site` must be
 * `same-origin` and `Origin` must be exactly `expectedOrigin`.
 */
export function checkRequestOrigin(
  headers: Headers,
  expectedOrigin: string,
  { requireHeaders = false }: OriginCheckOptions = {},
): OriginCheckResult {
  const fetchSite = headers.get('sec-fetch-site');
  if (fetchSite !== null && fetchSite !== 'same-origin') {
    return 'cross-origin-fetch';
  }
  const origin = headers.get('origin');
  if (origin !== null && origin !== expectedOrigin) {
    return 'foreign-origin';
  }
  if (requireHeaders && fetchSite === null && origin === null) {
    return 'missing-origin';
  }
  return 'ok';
}
