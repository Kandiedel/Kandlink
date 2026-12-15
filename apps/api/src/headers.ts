/**
 * Headers every answer of the API gets. Answers are JSON for programs: nothing may load,
 * run or frame them, no other site may read them in a browser (there are no CORS headers
 * at all), and nothing may be cached, since every answer belongs to one account.
 */
export function apiHeaders(https: boolean): Record<string, string> {
  return {
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    ...(https
      ? // Two years, all subdomains, ready for the HSTS preload list, like the other hosts.
        { 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload' }
      : {}),
  };
}
