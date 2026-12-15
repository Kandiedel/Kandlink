/**
 * The worked example on the start page: one long address and the short link it becomes.
 * The lengths and the saving are computed, so the figure always matches the configured
 * short link domain.
 */

/** A long address of the kind people shorten: a deep path and campaign parameters. */
export const sampleTargetUrl =
  'https://example.org/blog/2026/12/how-we-rebuilt-our-newsletter?utm_source=newsletter&utm_medium=email&utm_campaign=winter';

/** A code as the app generates them: seven characters, no look-alike letters. */
export const sampleCode = 'k7xQp2m';

export interface ShorteningExample {
  /** Host and path of the long address, without the scheme. */
  readonly path: string;
  /** Its query string, from the `?`. */
  readonly query: string;
  /** Characters of the long address without the scheme. */
  readonly longLength: number;
  /** The short link without the scheme, e.g. `ex.ample/k7xQp2m`. */
  readonly shortLink: string;
  readonly shortLength: number;
  /** How much shorter the link is, in whole percent. */
  readonly percentSaved: number;
}

/** Both addresses are counted without `https://`, as people read and type them. */
export function shorteningExample(shortLinkHost: string): ShorteningExample {
  const target = new URL(sampleTargetUrl);
  const path = `${target.host}${target.pathname}`;
  const longLength = path.length + target.search.length;
  const shortLink = `${shortLinkHost}/${sampleCode}`;
  return {
    path,
    query: target.search,
    longLength,
    shortLink,
    shortLength: shortLink.length,
    percentSaved: Math.round((1 - shortLink.length / longLength) * 100),
  };
}

export interface ApiExample {
  readonly endpoint: string;
  /** An API key with its prefix and the secret parts masked. */
  readonly maskedKey: string;
  readonly shortUrl: string;
}

/** The request and answer shown in the API section, built from the configured origins. */
export function apiExample(options: {
  readonly apiOrigin: string;
  readonly apiKeyPrefix: string;
  readonly shortLinkOrigin: string;
}): ApiExample {
  return {
    endpoint: new URL('/v1/links', options.apiOrigin).href,
    maskedKey: `${options.apiKeyPrefix}_••••••••_••••`,
    shortUrl: `${options.shortLinkOrigin}/${sampleCode}`,
  };
}
