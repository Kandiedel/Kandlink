import type { SiteConfig } from './config.ts';

/** The public short URL for a short code, e.g. `https://ex.ample/k7xQp2m`. */
export function shortLinkUrl(config: SiteConfig, code: string): string {
  return `${config.origins.shortLink}/${encodeURIComponent(code)}`;
}

/**
 * An absolute URL on one of the configured origins, for canonical links, emails and
 * redirects. `path` must be root-relative so that it can never switch to another host.
 */
export function absoluteUrl(origin: string, path: `/${string}`): string {
  if (path.startsWith('//')) {
    throw new TypeError('path must be root-relative, not protocol-relative');
  }
  return new URL(path, origin).href;
}

/**
 * True if `hostname` is one of this installation's host names or a subdomain of one.
 * Expects a host name without port, as `URL.hostname` returns it.
 */
export function isOwnHostname(config: SiteConfig, hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/\.$/, '');
  return config.ownHostnames.some((own) => normalized === own || normalized.endsWith(`.${own}`));
}
