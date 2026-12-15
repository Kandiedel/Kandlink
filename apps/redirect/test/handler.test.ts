import { getTranslator } from '@kandlink/i18n';
import { describe, expect, it } from 'vitest';

import { pageContentSecurityPolicy, resourceContentSecurityPolicy } from '../src/headers.ts';

import { assets, setup } from './support.ts';

const target = {
  id: '00000000-0000-4000-8000-000000000001',
  targetUrl: 'https://destination.example/path?q=1',
  status: 'active',
  expiresAt: null,
  blockedAt: null,
} as const;

function text(body: string | Uint8Array): string {
  return typeof body === 'string' ? body : new TextDecoder().decode(body);
}

describe('redirects', () => {
  it('sends a found short link to its target, uncached so every click reaches the service', async () => {
    const service = setup();
    service.outcome = { kind: 'redirect', target };
    const response = await service.send({ target: '/launch' });
    expect(response.status).toBe(302);
    expect(response.headers).toMatchObject({
      Location: target.targetUrl,
      'Cache-Control': 'private, max-age=0',
      'Content-Security-Policy': resourceContentSecurityPolicy,
      'X-Content-Type-Options': 'nosniff',
      'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
    });
    expect(response.headers).not.toHaveProperty('Referrer-Policy');
    expect(response.body).toBe('');
    expect(service.resolved).toEqual(['launch']);
  });

  it('ignores the query string of a short link', async () => {
    const service = setup();
    service.outcome = { kind: 'redirect', target };
    const response = await service.send({ target: '/launch?utm_source=x#top' });
    expect(response.status).toBe(302);
    expect(service.resolved).toEqual(['launch']);
  });

  it('answers HEAD like GET', async () => {
    const service = setup();
    service.outcome = { kind: 'redirect', target };
    const response = await service.send({ method: 'HEAD', target: '/launch' });
    expect(response.status).toBe(302);
    expect(response.headers['Location']).toBe(target.targetUrl);
  });

  it('refuses other methods without a lookup', async () => {
    const service = setup();
    const response = await service.send({ method: 'POST', target: '/launch' });
    expect(response.status).toBe(405);
    expect(response.headers['Allow']).toBe('GET, HEAD');
    expect(service.resolved).toEqual([]);
    expect(service.rateLimiter.subjects).toEqual([]);
  });

  it('leads the root to the product website', async () => {
    const service = setup();
    const response = await service.send({ target: '/' });
    expect(response.status).toBe(302);
    expect(response.headers['Location']).toBe('https://example.com');
    expect(response.headers['Cache-Control']).toBe('public, max-age=3600');
  });
});

describe('click counting', () => {
  const browser =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

  it('records a redirect from a browser with what the statistics need', async () => {
    const service = setup();
    service.outcome = { kind: 'redirect', target };
    await service.send({
      target: '/launch',
      headers: new Headers({ 'User-Agent': browser, Referer: 'https://news.example.org/a' }),
    });
    expect(service.clicks).toHaveLength(1);
    expect(service.clicks[0]).toMatchObject({
      linkId: target.id,
      referer: 'https://news.example.org/a',
      userAgent: browser,
      clientAddress: '203.0.113.7',
    });
  });

  it.each([
    ['HEAD requests', { method: 'HEAD', headers: new Headers({ 'User-Agent': browser }) }],
    ['requests without a user agent', { headers: new Headers() }],
    [
      'crawlers',
      {
        headers: new Headers({
          'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
        }),
      },
    ],
    [
      'link previews of messengers',
      { headers: new Headers({ 'User-Agent': 'WhatsApp/2.23.20.0 A' }) },
    ],
    ['scripts', { headers: new Headers({ 'User-Agent': 'curl/8.11.0' }) }],
    [
      'prefetches (Sec-Purpose)',
      { headers: new Headers({ 'User-Agent': browser, 'Sec-Purpose': 'prefetch;prerender' }) },
    ],
    [
      'prefetches (Purpose)',
      { headers: new Headers({ 'User-Agent': browser, Purpose: 'prefetch' }) },
    ],
  ] as const)('does not count %s', async (_label, request) => {
    const service = setup();
    service.outcome = { kind: 'redirect', target };
    const response = await service.send({ target: '/launch', ...request });
    expect(response.status).toBe(302);
    expect(service.clicks).toEqual([]);
  });

  it('does not count error pages', async () => {
    const service = setup();
    service.outcome = { kind: 'expired' };
    await service.send({ target: '/launch', headers: new Headers({ 'User-Agent': browser }) });
    expect(service.clicks).toEqual([]);
  });
});

describe('error pages', () => {
  it.each([
    ['notFound', 404],
    ['expired', 410],
    ['disabled', 404],
    ['blocked', 410],
  ] as const)('shows the %s page with status %i', async (kind, status) => {
    const service = setup();
    service.outcome = { kind };
    const response = await service.send({ target: '/launch' });
    expect(response.status).toBe(status);
    expect(response.headers).toMatchObject({
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': pageContentSecurityPolicy,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      Vary: 'Accept-Language',
      'Content-Language': 'en',
    });
    const page = text(response.body);
    const { t } = getTranslator('en');
    expect(page).toContain(`<h1 id="title" class="title">${t(`redirect.${kind}.title`)}</h1>`);
    expect(page).toContain('short.example/launch');
    expect(page).toContain('href="https://app.example.com/report?code=launch"');
    expect(page).toContain('<meta name="robots" content="noindex" />');
    expect(page).not.toContain('<script');
  });

  it('speaks the language the browser asks for', async () => {
    const service = setup();
    service.outcome = { kind: 'expired' };
    const response = await service.send({
      target: '/launch',
      headers: new Headers({ 'Accept-Language': 'de-DE,de;q=0.9,en;q=0.5' }),
    });
    expect(response.headers['Content-Language']).toBe('de');
    const page = text(response.body);
    expect(page).toContain('<html lang="de">');
    expect(page).toContain(getTranslator('de').t('redirect.expired.title'));
  });

  it('links its stylesheet and favicon from this host', async () => {
    const service = setup();
    const page = text((await service.send({ target: '/launch' })).body);
    expect(page).toContain(`<link rel="stylesheet" href="${assets.stylesheet}" />`);
    expect(page).toContain(`href="${assets.favicon}"`);
    expect(page).toContain('href="https://example.com"');
  });

  it('answers codes that cannot exist without a lookup and without echoing them', async () => {
    const service = setup();
    const response = await service.send({ target: '/%3Cscript%3E' });
    expect(response.status).toBe(404);
    const page = text(response.body);
    expect(page).not.toContain('%3Cscript');
    // The way to report stays, without a code to fill in.
    expect(page).toContain('href="https://app.example.com/report"');
    expect(service.resolved).toEqual([]);
    expect(service.rateLimiter.subjects).toEqual([]);
  });

  it.each(['//evil.example/x', 'http://short.example/launch', `/${'a'.repeat(2048)}`, '*'])(
    'treats the request target %s as not found',
    async (requestTarget) => {
      const service = setup();
      const response = await service.send({ target: requestTarget });
      expect(response.status).toBe(404);
      expect(service.resolved).toEqual([]);
    },
  );

  it('does not serve unknown files', async () => {
    const service = setup();
    const response = await service.send({ target: '/assets/page.css' });
    expect(response.status).toBe(404);
  });
});

describe('rate limit', () => {
  it('counts short link requests per client address', async () => {
    const service = setup();
    await service.send({ target: '/launch' });
    await service.send({ target: '/launch', clientAddress: null });
    expect(service.rateLimiter.subjects).toEqual(['203.0.113.7', 'unknown-client']);
  });

  it('refuses too many requests with a page and Retry-After, before any lookup', async () => {
    const service = setup();
    service.rateLimiter.decision = { allowed: false, reason: 'limited', retryAfterSeconds: 12 };
    const response = await service.send({ target: '/launch' });
    expect(response.status).toBe(429);
    expect(response.headers['Retry-After']).toBe('12');
    expect(text(response.body)).toContain(getTranslator('en').t('redirect.tooManyRequests.title'));
    expect(service.resolved).toEqual([]);
    expect(service.warnings).toHaveLength(1);
  });

  it('answers 503 when the limiter refuses because it is unavailable', async () => {
    const service = setup();
    service.rateLimiter.decision = { allowed: false, reason: 'unavailable', retryAfterSeconds: 5 };
    const response = await service.send({ target: '/launch' });
    expect(response.status).toBe(503);
    expect(response.headers['Retry-After']).toBe('5');
  });
});

describe('failures', () => {
  it('answers 503 with Retry-After when the lookup fails, and logs it', async () => {
    const service = setup();
    service.outcome = new Error('database down');
    const response = await service.send({ target: '/launch' });
    expect(response.status).toBe(503);
    expect(response.headers['Retry-After']).toBe('30');
    expect(text(response.body)).toContain(getTranslator('en').t('redirect.unavailable.title'));
    expect(service.errors).toHaveLength(1);
  });
});

describe('assets', () => {
  it('serves the stylesheet for good, with security headers', async () => {
    const service = setup();
    const response = await service.send({ target: assets.stylesheet });
    expect(response.status).toBe(200);
    expect(response.headers).toMatchObject({
      'Content-Type': 'text/css; charset=utf-8',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    expect(service.resolved).toEqual([]);
  });

  it('serves the favicon', async () => {
    const service = setup();
    const response = await service.send({ target: '/favicon.ico' });
    expect(response.status).toBe(200);
    expect(response.headers['Cache-Control']).toBe('public, max-age=86400');
  });
});
