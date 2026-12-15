// Renders the app through the real React Router server build (via Vite's SSR module
// loader), so these tests see exactly the HTML and headers a browser would receive.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { brandAssetPaths } from '@kandlink/site-config/brand-assets';
import { createRequestHandler, RouterContextProvider } from 'react-router';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { appContextsOf } from '../server/build.ts';

import { createTestAuth } from './support/auth.ts';
import { startTestApp, testAppOrigin as appOrigin } from './support/test-app.ts';

import type { TestApp } from './support/test-app.ts';

// The same directory vite.config.ts serves as the public directory.
const publicDir = fileURLToPath(new URL('../../../assets/brand/public', import.meta.url));

let app: TestApp;
let handle: (request: Request) => Promise<Response>;

beforeAll(async () => {
  app = await startTestApp();
  const handler = createRequestHandler(app.loadBuild, 'development');
  const contexts = appContextsOf(await app.loadBuild());
  const auth = createTestAuth();
  handle = (request) => {
    const context = new RouterContextProvider();
    context.set(contexts.authServices, auth.services);
    return handler(request, context);
  };
});

afterAll(async () => {
  await app.close();
});

function get(path: string, headers: Record<string, string> = {}): Promise<Response> {
  return handle(new Request(new URL(path, appOrigin), { headers }));
}

interface CsrfPair {
  /** `Cookie` header value with the seed. */
  readonly cookie: string;
  /** Token from the hidden form field. */
  readonly token: string;
}

/** Visits the sign-in page like a browser and keeps the CSRF cookie and the form token. */
async function fetchCsrfPair(): Promise<CsrfPair> {
  const response = await get('/login');
  const cookie = /^csrf=[^;]+/.exec(response.headers.get('set-cookie') ?? '')?.[0];
  const token = /name="csrf" value="([^"]+)"/.exec(await response.text())?.[1];
  if (cookie === undefined || token === undefined) {
    throw new Error('The sign-in page did not issue a CSRF cookie and token');
  }
  return { cookie, token };
}

function rawPost(
  path: string,
  form: Record<string, string>,
  headers: Record<string, string> = {},
): Promise<Response> {
  return handle(
    new Request(new URL(path, appOrigin), {
      method: 'POST',
      headers,
      body: new URLSearchParams(form),
    }),
  );
}

/** Submits a form the way the browser does from the app: same origin, cookie and token. */
async function post(path: string, form: Record<string, string>): Promise<Response> {
  const { cookie, token } = await fetchCsrfPair();
  return rawPost(
    path,
    { ...form, csrf: token },
    { origin: appOrigin, 'sec-fetch-site': 'same-origin', cookie },
  );
}

function htmlTag(html: string): string {
  return /<html[^>]*>/.exec(html)?.[0] ?? '';
}

describe('server-rendered language and theme', () => {
  it('renders English and the system theme without preferences', async () => {
    const html = await (await get('/login')).text();
    expect(htmlTag(html)).toBe('<html lang="en" data-theme="system">');
    expect(html).toContain('<meta name="color-scheme" content="dark light"/>');
    expect(html).toContain('media="(prefers-color-scheme: dark)"');
    expect(html).toContain('media="(prefers-color-scheme: light)"');
    expect(html).toContain('<title>Sign in · Testbrand</title>');
    expect(html).toContain('aria-label="Preferences"');
  });

  it('renders language and theme from the cookies', async () => {
    const html = await (await get('/login', { cookie: 'lang=de; theme=light' })).text();
    expect(htmlTag(html)).toBe('<html lang="de" data-theme="light">');
    expect(html).toContain('<meta name="color-scheme" content="light"/>');
    expect(html).toContain('<title>Anmelden · Testbrand</title>');
    expect(html).toContain('aria-label="Einstellungen"');
    expect(html).toMatch(/lang="de" aria-pressed="true"[^>]*>DE</);
    expect(html).toMatch(/aria-label="Hell" aria-pressed="true"/);
  });

  it('negotiates the language from Accept-Language without a cookie', async () => {
    const html = await (
      await get('/login', { 'accept-language': 'de-AT,de;q=0.9,en;q=0.5' })
    ).text();
    expect(htmlTag(html)).toBe('<html lang="de" data-theme="system">');
  });

  it('ignores invalid cookie values', async () => {
    const html = await (await get('/login', { cookie: 'lang=xx; theme=neon' })).text();
    expect(htmlTag(html)).toBe('<html lang="en" data-theme="system">');
  });

  it('links the icons and the manifest', async () => {
    const html = await (await get('/login')).text();
    for (const path of [
      brandAssetPaths.faviconIco,
      brandAssetPaths.faviconSvg,
      brandAssetPaths.appleTouchIcon,
      '/manifest.webmanifest',
    ]) {
      expect(html).toContain(`href="${path}"`);
    }
  });

  it('preloads no font the start page does not use', async () => {
    // The start page has no body text (only medium and bold weights), so a preload of the
    // body face would never be used and the browser would warn about it.
    const html = await (await get('/login')).text();
    expect(html).not.toMatch(/<link[^>]*rel="preload"[^>]*as="font"/);
  });
});

describe('security headers', () => {
  function nonceOf(response: Response): string {
    return /'nonce-([^']+)'/.exec(response.headers.get('content-security-policy') ?? '')?.[1] ?? '';
  }

  it('puts the request nonce on every script and changes it per request', async () => {
    const first = await get('/login');
    const second = await get('/login');
    const nonce = nonceOf(first);
    expect(nonce).not.toBe('');
    expect(nonceOf(second)).not.toBe(nonce);
    const scripts = (await first.text()).match(/<script[^>]*>/g) ?? [];
    expect(scripts.length).toBeGreaterThan(0);
    for (const script of scripts) {
      expect(script).toContain(`nonce="${nonce}"`);
    }
  });

  it('renders no inline style attributes, which the policy would block', async () => {
    const html = await (await get('/login', { cookie: 'lang=de; theme=dark' })).text();
    expect(html).not.toMatch(/\sstyle=/);
  });

  it('keeps documents out of shared caches', async () => {
    expect((await get('/login')).headers.get('cache-control')).toBe('private, no-cache');
  });

  it.each([
    ['a document', () => get('/login')],
    ['a redirect', () => post('/preferences', { theme: 'dark', returnTo: '/' })],
    ['a rejected form', () => post('/preferences', { theme: 'neon' })],
    ['a resource', () => get('/manifest.webmanifest')],
    ['an unknown URL', () => get('/does-not-exist')],
  ])('are set on %s', async (_name, request) => {
    const response = await request();
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('referrer-policy')).toBe('same-origin');
    // Served over http in this test, so no HSTS.
    expect(response.headers.has('strict-transport-security')).toBe(false);
  });

  it('answers unknown URLs with 404', async () => {
    expect((await get('/does-not-exist')).status).toBe(404);
  });
});

describe('error pages', () => {
  it('renders the 404 page for unknown URLs', async () => {
    const response = await get('/no/such/page');
    expect(response.status).toBe(404);
    const html = await response.text();
    expect(html).toContain('>404</p>');
    expect(html).toContain('>Page not found</h1>');
    expect(html).toContain('<title>Page not found · Testbrand</title>');
  });

  it('renders the 404 page in the chosen language', async () => {
    // Chrome DevTools requests this path on every page load in development.
    const response = await get('/.well-known/appspecific/com.chrome.devtools.json', {
      cookie: 'lang=de',
    });
    expect(response.status).toBe(404);
    const html = await response.text();
    expect(htmlTag(html)).toBe('<html lang="de" data-theme="system">');
    expect(html).toContain('>Seite nicht gefunden</h1>');
    expect(html).toContain('<title>Seite nicht gefunden · Testbrand</title>');
  });

  it('does not log expected 404s to the server console', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await (await get('/does-not-exist')).text();
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      consoleError.mockRestore();
    }
  });

  it('renders the request error page for tampered preference forms', async () => {
    const response = await post('/preferences', { theme: 'neon' });
    expect(response.status).toBe(400);
    expect(await response.text()).toContain('>Request not processed</h1>');
  });

  it('renders refused submissions in the chosen language and theme, with the brand', async () => {
    const { cookie, token } = await fetchCsrfPair();
    const preferences = 'lang=de; theme=dark';
    const invalid = await rawPost(
      '/preferences',
      { theme: 'neon', csrf: token },
      { origin: appOrigin, cookie: `${cookie}; ${preferences}` },
    );
    const forged = await rawPost('/preferences', { theme: 'dark' }, { cookie: preferences });
    for (const response of [invalid, forged]) {
      const html = await response.text();
      expect(htmlTag(html)).toBe('<html lang="de" data-theme="dark">');
      expect(html).toContain('>Anfrage nicht verarbeitet</h1>');
      expect(html).toContain('<title>Anfrage nicht verarbeitet · Testbrand</title>');
    }
    expect([invalid.status, forged.status]).toEqual([400, 403]);
  });

  it('answers POST requests to pages without an action with 405', async () => {
    const response = await post('/', { anything: '1' });
    expect(response.status).toBe(405);
    expect(await response.text()).toContain('>Request not processed</h1>');
  });

  it('has no preferences page and sends visitors to the start page', async () => {
    const response = await get('/preferences');
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/');
  });
});

describe('POST /preferences', () => {
  it('stores the theme on the parent domain and returns to the page', async () => {
    const response = await post('/preferences', { theme: 'dark', returnTo: '/links?page=2' });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/links?page=2');
    expect(response.headers.get('set-cookie')).toBe(
      'theme=dark; Path=/; Max-Age=31536000; Domain=brand.localhost; SameSite=Lax; HttpOnly',
    );
  });

  it('stores the language', async () => {
    const response = await post('/preferences', { locale: 'de', returnTo: '/' });
    expect(response.headers.get('set-cookie')).toMatch(/^lang=de; /);
  });

  it.each([
    '//evil.example/',
    '/\\evil.example',
    'https://evil.example/',
    'javascript:alert(1)',
    '',
  ])('never redirects off-site (%j)', async (returnTo) => {
    const response = await post('/preferences', { theme: 'light', returnTo });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/');
  });

  it.each([{ theme: 'neon' }, { locale: 'fr' }, { theme: 'dark', locale: 'de' }, {}])(
    'rejects invalid submissions (%j) without setting a cookie',
    async (form) => {
      const response = await post('/preferences', form);
      expect(response.status).toBe(400);
      expect(response.headers.get('set-cookie')).toBeNull();
    },
  );
});

describe('CSRF protection', () => {
  const form = { theme: 'dark', returnTo: '/' };

  it('issues a host-only, script-proof cookie once and a signed token in every form', async () => {
    const response = await get('/login');
    expect(response.headers.get('set-cookie')).toMatch(
      /^csrf=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax$/,
    );
    const html = await response.text();
    const tokens = [...html.matchAll(/name="csrf" value="([\w-]{43})"/g)].map((match) => match[1]);
    expect(tokens).toHaveLength(html.match(/<form/g)?.length ?? 0);
    expect(new Set(tokens).size).toBe(1);

    const { cookie } = await fetchCsrfPair();
    const again = await get('/login', { cookie });
    expect(again.headers.get('set-cookie')).toBeNull();
    expect(cookie).not.toContain(tokens[0] ?? '');
  });

  it('accepts a same-origin submission with cookie and token', async () => {
    const response = await post('/preferences', form);
    expect(response.status).toBe(303);
  });

  it('rejects a submission without a token', async () => {
    const { cookie } = await fetchCsrfPair();
    const response = await rawPost('/preferences', form, { origin: appOrigin, cookie });
    expect(response.status).toBe(403);
    expect(await response.text()).toContain('Request not processed');
    expect(response.headers.get('content-security-policy')).not.toBeNull();
  });

  it('rejects a token that belongs to another cookie', async () => {
    const mine = await fetchCsrfPair();
    const theirs = await fetchCsrfPair();
    const response = await rawPost(
      '/preferences',
      { ...form, csrf: theirs.token },
      { origin: appOrigin, cookie: mine.cookie },
    );
    expect(response.status).toBe(403);
  });

  it('rejects a submission without the cookie', async () => {
    const { token } = await fetchCsrfPair();
    const response = await rawPost('/preferences', { ...form, csrf: token }, { origin: appOrigin });
    expect(response.status).toBe(403);
  });

  it('rejects a valid pair sent from another site', async () => {
    const { cookie, token } = await fetchCsrfPair();
    const body = { ...form, csrf: token };
    const crossSite = await rawPost('/preferences', body, {
      'sec-fetch-site': 'cross-site',
      cookie,
    });
    expect(crossSite.status).toBe(403);
    const sameSite = await rawPost('/preferences', body, { 'sec-fetch-site': 'same-site', cookie });
    expect(sameSite.status).toBe(403);
    // React Router itself refuses actions from a foreign Origin before any middleware runs.
    const foreign = await rawPost('/preferences', body, {
      origin: 'http://evil.localhost',
      cookie,
    });
    expect(foreign.status).toBe(400);
  });

  it('protects the data requests of JavaScript submissions as well', async () => {
    const { cookie, token } = await fetchCsrfPair();
    const headers = { origin: appOrigin, 'sec-fetch-site': 'same-origin', cookie };
    expect((await rawPost('/preferences.data', form, headers)).status).toBe(403);
    expect((await rawPost('/preferences.data', { ...form, csrf: token }, headers)).status).toBe(
      202,
    );
  });
});

describe('GET /manifest.webmanifest', () => {
  it('describes the app with the configured brand and icons', async () => {
    const response = await get('/manifest.webmanifest');
    expect(response.headers.get('content-type')).toBe('application/manifest+json');
    const manifest: unknown = await response.json();
    expect(manifest).toMatchObject({
      name: 'Testbrand',
      start_url: '/',
      display: 'standalone',
      icons: [
        { src: brandAssetPaths.icon192, sizes: '192x192' },
        { src: brandAssetPaths.icon512, sizes: '512x512' },
        { src: brandAssetPaths.iconMaskable512, purpose: 'maskable' },
      ],
    });
  });

  it('only references brand assets that exist in the public directory', () => {
    for (const path of Object.values(brandAssetPaths)) {
      expect(existsSync(join(publicDir, path)), path).toBe(true);
    }
  });
});
