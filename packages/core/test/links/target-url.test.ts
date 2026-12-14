import { describe, expect, it } from 'vitest';

import { checkTargetUrl } from '../../src/index.ts';

const policy = {
  ownHostnames: ['example.com', 'www.example.com', 'app.example.com', 'short.example'],
  blockedDomains: ['bad.example'],
};

const check = (input: string) => checkTargetUrl(input, policy);

describe('target URLs', () => {
  it('accepts http and https addresses and normalizes them', () => {
    expect(check(' https://Docs.Example.org/Guide?a=1#top ')).toEqual({
      ok: true,
      url: 'https://docs.example.org/Guide?a=1#top',
    });
    expect(check('http://example.org')).toEqual({ ok: true, url: 'http://example.org/' });
  });

  it('takes an address without a scheme as https', () => {
    expect(check('example.org/page')).toEqual({ ok: true, url: 'https://example.org/page' });
  });

  it('writes international names as punycode', () => {
    expect(check('https://bücher.example/')).toEqual({
      ok: true,
      url: 'https://xn--bcher-kva.example/',
    });
  });

  it('asks for an address when there is none', () => {
    expect(check('  ')).toEqual({ ok: false, error: 'targetUrl.required' });
  });

  it.each([
    'javascript:alert(1)',
    'ftp://example.org/file',
    'data:text/html,hi',
    'mailto:a@b.example',
  ])('refuses the scheme of %s', (input) => {
    expect(check(input)).toEqual({ ok: false, error: 'targetUrl.scheme' });
  });

  it.each([
    'https://',
    'https://localhost/',
    'https://intranet/',
    'http://127.0.0.1/',
    'http://[::1]/',
    'https://192.168.1.1/',
    'https://exa mple.org/',
    'https://example.123/',
  ])('refuses %s as no public web address', (input) => {
    expect(check(input)).toEqual({ ok: false, error: 'targetUrl.invalid' });
  });

  it('refuses credentials that hide the real host', () => {
    expect(check('https://bank.example@evil.example/')).toEqual({
      ok: false,
      error: 'targetUrl.credentials',
    });
  });

  it('refuses addresses over 2048 characters', () => {
    const base = 'https://example.org/';
    expect(check(base + 'a'.repeat(2048 - base.length)).ok).toBe(true);
    expect(check(base + 'a'.repeat(2049 - base.length))).toEqual({
      ok: false,
      error: 'targetUrl.tooLong',
    });
    // Encoding can make the stored address longer than the input.
    expect(check(`${base}${'ä'.repeat(500)}`)).toEqual({ ok: false, error: 'targetUrl.tooLong' });
  });

  it.each([
    'https://short.example/abc',
    'https://SHORT.example./abc',
    'https://app.example.com/links',
    'https://example.com',
    'https://www.example.com',
    'https://deep.sub.example.com/',
  ])('refuses %s, which points to this installation', (input) => {
    expect(check(input)).toEqual({ ok: false, error: 'targetUrl.ownDomain' });
  });

  it('refuses blocked domains and their subdomains, but not look-alikes', () => {
    expect(check('https://bad.example/x')).toEqual({ ok: false, error: 'targetUrl.blocked' });
    expect(check('https://www.bad.example/')).toEqual({ ok: false, error: 'targetUrl.blocked' });
    expect(check('https://notbad.example/').ok).toBe(true);
    expect(check('https://example.com.evil.example/').ok).toBe(true);
  });
});
