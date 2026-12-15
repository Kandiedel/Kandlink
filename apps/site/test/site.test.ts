// Renders the website through the real React Router server build (via Vite's SSR module
// loader), so these tests see exactly the HTML and headers a browser would receive.
import { createRequestHandler, RouterContextProvider } from 'react-router';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startTestSite, testAppOrigin, testSiteOrigin } from './support/test-app.ts';

import type { TestSite } from './support/test-app.ts';

let site: TestSite;
let handle: (request: Request) => Promise<Response>;

beforeAll(async () => {
  site = await startTestSite();
  const handler = createRequestHandler(site.loadBuild, 'development');
  handle = (request) => handler(request, new RouterContextProvider());
});

afterAll(async () => {
  await site.close();
});

function get(path: string, headers: Record<string, string> = {}): Promise<Response> {
  return handle(new Request(new URL(path, testSiteOrigin), { headers }));
}

function post(
  path: string,
  form: Record<string, string>,
  headers: Record<string, string>,
): Promise<Response> {
  return handle(
    new Request(new URL(path, testSiteOrigin), {
      method: 'POST',
      headers,
      body: new URLSearchParams(form),
    }),
  );
}

/** What a browser sends with a form submitted from a page of the website itself. */
const sameOrigin = { origin: testSiteOrigin, 'sec-fetch-site': 'same-origin' };

describe('pages', () => {
  it('renders the start page with the security headers and a strict, nonce-based CSP', async () => {
    const response = await get('/');
    expect(response.status).toBe(200);
    const policy = response.headers.get('content-security-policy') ?? '';
    const nonce = /'nonce-([^']+)'/.exec(policy)?.[1];
    expect(nonce).toBeDefined();
    expect(policy).toMatch(/script-src 'self' 'nonce-[^']+';/);
    // The start page's form sends the long URL to the web app.
    expect(policy).toContain(`form-action 'self' ${testAppOrigin};`);
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('cache-control')).toBe('private, no-cache');
    const html = await response.text();
    expect(html).toContain(`nonce="${String(nonce)}"`);
    expect(html).toContain('<html lang="en" data-theme="system">');
  });

  it('links into the web app and to the legal pages, with brand names from the config', async () => {
    const html = await (await get('/')).text();
    expect(html).toContain(`href="${testAppOrigin}/login"`);
    expect(html).toContain('href="/docs"');
    expect(html).toContain('href="/docs/api"');
    expect(html).toContain('href="/imprint"');
    expect(html).toContain('href="/privacy"');
    expect(html).toContain('a Parent product');
    expect(html).toContain('href="http://parent.localhost"');
    expect(html).not.toMatch(/<nav[^>]*>[^]*Sign in[^]*<\/nav>/);
  });

  it('sends the long URL of the start page to the app with a plain GET form', async () => {
    const html = await (await get('/')).text();
    const form = /<form[^>]*>/.exec(html)?.[0] ?? '';
    expect(form).toContain('method="get"');
    expect(form).toContain(`action="${testAppOrigin}/links/new"`);
    const input = /<input[^>]*id="home-url"[^>]*>/.exec(html)?.[0] ?? '';
    expect(input).toContain('name="url"');
    expect(input).toContain('type="url"');
    expect(input).toContain('maxLength="2048"');
    expect(html).toContain('<label for="home-url" class="visually-hidden">Long URL</label>');
  });

  it('builds every example on the start page from the configuration', async () => {
    const html = await (await get('/')).text();
    expect(html).toContain('short links on short.localhost:5176.');
    expect(html).toContain('short.localhost:5176/launch-day');
    expect(html).toContain('curl -X POST http://api.brand.localhost:5175/v1/links');
    expect(html).toContain('Bearer tb_••••••••_••••');
    expect(html).toContain('&quot;shortUrl&quot;: &quot;http://short.localhost:5176/k7xQp2m&quot;');
    // The figure's numbers follow the short link domain: 113 characters become 28.
    expect(html).toContain(
      'aria-label="An address of 113 characters becomes the short link short.localhost:5176/k7xQp2m with 28 characters."',
    );
    expect(html).toContain('28 · −75%');
    // The default retention period of the click aggregation.
    expect(html).toContain('After 90 days, raw data is reduced to daily totals.');
    expect(html).toContain('href="/docs/api"');
  });

  it('shows the start page in German', async () => {
    const html = await (await get('/', { cookie: 'lang=de' })).text();
    expect(html).toContain('Alles läuft auf einen Punkt zu.');
    expect(html).toContain('placeholder="Lange URL einfügen"');
    expect(html).toContain('Rohdaten werden nach 90 Tagen zu Tageswerten zusammengefasst.');
    expect(html).toContain('28 · −75 %');
  });

  it('links abuse reports from the imprint into the web app', async () => {
    const html = await (await get('/imprint')).text();
    expect(html).toContain(`href="${testAppOrigin}/report"`);
  });

  it('sets canonical and social tags from the configured origin, not from the request', async () => {
    const response = await handle(
      new Request(new URL('/privacy', testSiteOrigin), { headers: { host: 'evil.example' } }),
    );
    const html = await response.text();
    expect(html).toContain(`<link rel="canonical" href="${testSiteOrigin}/privacy"/>`);
    expect(html).toContain(`<meta property="og:url" content="${testSiteOrigin}/privacy"/>`);
    expect(html).toContain(`content="${testSiteOrigin}/og/default.png"`);
    expect(html).toContain('<title>Privacy · Testbrand</title>');
  });

  it('shows the legal pages as marked templates in the visitor language', async () => {
    const imprint = await (await get('/imprint')).text();
    expect(imprint).toContain('This page is a template.');
    expect(imprint).toContain('to be completed');
    expect(imprint).toContain('short.localhost');

    const german = await (await get('/imprint', { cookie: 'lang=de' })).text();
    expect(german).toContain('<html lang="de"');
    expect(german).toContain('Diese Seite ist eine Vorlage.');
    expect(german).toContain('§ 5 Digitale-Dienste-Gesetz');

    const privacy = await (await get('/privacy', { 'accept-language': 'de-DE,de;q=0.9' })).text();
    expect(privacy).toContain('Datenschutz');
    expect(privacy).toContain('href="https://db-ip.com"');
  });

  it('answers unknown paths with the 404 page, with headers', async () => {
    const response = await get('/does-not-exist');
    expect(response.status).toBe(404);
    expect(response.headers.get('content-security-policy')).toContain("'nonce-");
    expect(await response.text()).toContain('Page not found');
  });
});

describe('language and theme switchers', () => {
  it('stores a choice made on the website and returns to the page', async () => {
    const response = await post('/preferences', { locale: 'de', returnTo: '/privacy' }, sameOrigin);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/privacy');
    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^lang=de;/);
    // Shared with the web app on the subdomain.
    expect(cookie).toContain('Domain=brand.localhost');
  });

  it('accepts a request that names the website in only one of the two headers', async () => {
    expect(
      (await post('/preferences', { theme: 'light' }, { origin: testSiteOrigin })).status,
    ).toBe(303);
    expect(
      (await post('/preferences', { theme: 'light' }, { 'sec-fetch-site': 'same-origin' })).status,
    ).toBe(303);
  });

  it('refuses submissions from other origins, even from the web app', async () => {
    // A foreign Origin is already refused by React Router itself (400), the rest by the
    // website's origin check (403).
    for (const [headers, status] of [
      [{ origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }, 400],
      [{ origin: testAppOrigin }, 400],
      [{ 'sec-fetch-site': 'same-site' }, 403],
      [{ 'sec-fetch-site': 'cross-site' }, 403],
    ] as const) {
      const response = await post('/preferences', { theme: 'dark' }, headers);
      expect(response.status).toBe(status);
      expect(response.headers.has('set-cookie')).toBe(false);
    }
  });

  it('refuses submissions that carry neither Origin nor Sec-Fetch-Site', async () => {
    const response = await post('/preferences', { theme: 'dark' }, {});
    expect(response.status).toBe(403);
    expect(response.headers.has('set-cookie')).toBe(false);
  });

  it('refuses invalid values and sends a foreign return path to the start page', async () => {
    expect((await post('/preferences', { locale: 'fr' }, sameOrigin)).status).toBe(400);
    const response = await post(
      '/preferences',
      { theme: 'dark', returnTo: '//evil.example/' },
      sameOrigin,
    );
    expect(response.headers.get('location')).toBe('/');
  });
});
