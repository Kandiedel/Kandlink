import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import { createPwnedPasswordsCheck, noBreachedPasswordCheck } from '../../src/index.ts';

const password = 'password1234';
const digest = createHash('sha1').update(password).digest('hex').toUpperCase();
const prefix = digest.slice(0, 5);
const suffix = digest.slice(5);

type Fetch = typeof globalThis.fetch;

function fetchAnswering(body: string, status = 200) {
  return vi.fn<Fetch>().mockResolvedValue(new Response(body, { status }));
}

describe('createPwnedPasswordsCheck', () => {
  it('sends only the first five characters of the SHA-1, with padding requested', async () => {
    const fetch = fetchAnswering('');
    await createPwnedPasswordsCheck({ fetch, onUnavailable: vi.fn() }).isBreached(password);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(`https://api.pwnedpasswords.com/range/${prefix}`);
    expect(new Headers(init?.headers).get('add-padding')).toBe('true');
  });

  it('reports passwords found in breaches', async () => {
    const fetch = fetchAnswering(`0018A45C4D1DEF81644B54AB7F969B88D65:3\r\n${suffix}:42\r\n`);
    const check = createPwnedPasswordsCheck({ fetch, onUnavailable: vi.fn() });
    expect(await check.isBreached(password)).toBe(true);
  });

  it('ignores padding entries, which have a count of 0', async () => {
    const fetch = fetchAnswering(`${suffix}:0\r\n`);
    const check = createPwnedPasswordsCheck({ fetch, onUnavailable: vi.fn() });
    expect(await check.isBreached(password)).toBe(false);
  });

  it('accepts the password and reports the outage when the service fails', async () => {
    for (const fetch of [
      fetchAnswering('', 503),
      vi.fn<Fetch>().mockRejectedValue(new TypeError('fetch failed')),
    ]) {
      const onUnavailable = vi.fn();
      const check = createPwnedPasswordsCheck({ fetch, onUnavailable });
      expect(await check.isBreached(password)).toBe(false);
      expect(onUnavailable).toHaveBeenCalledOnce();
    }
  });

  it('gives up after the timeout', async () => {
    const fetch = vi.fn<Fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new Error('aborted'));
          });
        }),
    );
    const onUnavailable = vi.fn();
    const check = createPwnedPasswordsCheck({ fetch, onUnavailable, timeoutMs: 20 });
    expect(await check.isBreached(password)).toBe(false);
    expect(onUnavailable).toHaveBeenCalledOnce();
  });
});

describe('noBreachedPasswordCheck', () => {
  it('never reports a breach', async () => {
    expect(await noBreachedPasswordCheck.isBreached(password)).toBe(false);
  });
});
