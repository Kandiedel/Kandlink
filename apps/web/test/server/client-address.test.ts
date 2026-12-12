import { describe, expect, it } from 'vitest';

import { resolveClientAddress } from '../../server/client-address.ts';

describe('resolveClientAddress', () => {
  it('uses the socket address when no proxy is trusted, ignoring forwarded headers', () => {
    expect(
      resolveClientAddress({
        socketAddress: '203.0.113.7',
        forwardedFor: '198.51.100.1',
        trustedHops: 0,
      }),
    ).toBe('203.0.113.7');
  });

  it('takes the entry the trusted proxy appended, never a client-supplied one', () => {
    const resolve = (forwardedFor: string, trustedHops: number) =>
      resolveClientAddress({ socketAddress: '10.0.0.2', forwardedFor, trustedHops });
    expect(resolve('203.0.113.7', 1)).toBe('203.0.113.7');
    // The client sent a forged first entry; the proxy appended the real address.
    expect(resolve('198.51.100.1, 203.0.113.7', 1)).toBe('203.0.113.7');
    // Two proxies: the outer one appended the visitor, the inner one the outer proxy.
    expect(resolve('198.51.100.1, 203.0.113.7, 10.0.0.9', 2)).toBe('203.0.113.7');
  });

  it('returns no address when the request did not pass through all trusted proxies', () => {
    expect(
      resolveClientAddress({ socketAddress: '10.0.0.2', forwardedFor: null, trustedHops: 1 }),
    ).toBeNull();
    expect(
      resolveClientAddress({
        socketAddress: '10.0.0.2',
        forwardedFor: '203.0.113.7',
        trustedHops: 2,
      }),
    ).toBeNull();
  });

  it('accepts IPv6 and unwraps IPv4-mapped addresses', () => {
    const resolve = (socketAddress: string) =>
      resolveClientAddress({ socketAddress, forwardedFor: null, trustedHops: 0 });
    expect(resolve('2001:db8::1')).toBe('2001:db8::1');
    expect(resolve('::ffff:203.0.113.7')).toBe('203.0.113.7');
  });

  it('rejects anything that is not an IP address', () => {
    for (const forwardedFor of ['unknown', 'evil.example', '203.0.113.7:8080', '', '<script>']) {
      expect(
        resolveClientAddress({ socketAddress: '10.0.0.2', forwardedFor, trustedHops: 1 }),
      ).toBeNull();
    }
    expect(
      resolveClientAddress({ socketAddress: undefined, forwardedFor: null, trustedHops: 0 }),
    ).toBeNull();
  });
});
