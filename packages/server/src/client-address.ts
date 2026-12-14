import { isIP } from 'node:net';

export interface ClientAddressSource {
  /** Address of the TCP peer: the visitor, or the closest reverse proxy. */
  readonly socketAddress: string | undefined;
  /** The `X-Forwarded-For` request header, if any. */
  readonly forwardedFor: string | null;
  /**
   * Number of reverse proxies in front of the app that append to `X-Forwarded-For`
   * (`TRUST_PROXY_HOPS`). 0 means the app is reached directly.
   */
  readonly trustedHops: number;
}

/**
 * The visitor's IP address. Behind `trustedHops` proxies, the address is taken from the
 * right end of `X-Forwarded-For`: each trusted proxy appends the peer it saw, so the entry
 * `trustedHops` positions from the right was written by the outermost trusted proxy.
 * Everything further left was sent by the client and can be forged, so it is never used.
 */
export function resolveClientAddress({
  socketAddress,
  forwardedFor,
  trustedHops,
}: ClientAddressSource): string | null {
  if (trustedHops === 0) {
    return normalizeAddress(socketAddress);
  }
  const entries = (forwardedFor ?? '').split(',').map((entry) => entry.trim());
  const index = entries.length - trustedHops;
  // Fewer entries than proxies: the request did not pass through all of them.
  return index >= 0 ? normalizeAddress(entries[index]) : null;
}

/** Plain IPv4 for IPv4-mapped IPv6 (`::ffff:203.0.113.7`); anything else must be an IP. */
function normalizeAddress(value: string | undefined): string | null {
  if (value === undefined) {
    return null;
  }
  const address = value.toLowerCase().startsWith('::ffff:') ? value.slice(7) : value;
  return isIP(address) === 0 ? null : address;
}
