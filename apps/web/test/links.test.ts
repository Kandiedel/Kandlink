// Creating, viewing, editing and deleting links through the real server build, with the real
// account, session and link services on in-memory storage.
import { createRequestHandler, RouterContextProvider } from 'react-router';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { appContextsOf } from '../server/build.ts';

import { createTestAuth } from './support/auth.ts';
import { Browser } from './support/browser.ts';
import { startTestApp } from './support/test-app.ts';

import type { TestAuth } from './support/auth.ts';
import type { TestApp } from './support/test-app.ts';
import type { RateLimitDecision, RateLimiter, RateLimitRule } from '@kandlink/rate-limit';

let app: TestApp;
let auth: TestAuth;
let handle: (request: Request) => Promise<Response>;
/** Rate limit checks of the last requests, and whether to refuse link creation. */
let checks: { rule: string; subject: string }[];
let refuseLinks: boolean;

const limiter: RateLimiter = {
  check(rule: RateLimitRule, subject: string) {
    checks.push({ rule: rule.name, subject });
    const decision: RateLimitDecision =
      refuseLinks && rule.name === 'link-create-account'
        ? { allowed: false, reason: 'limited', retryAfterSeconds: 60 }
        : { allowed: true, remaining: 1 };
    return Promise.resolve(decision);
  },
};

beforeAll(async () => {
  app = await startTestApp();
  const handler = createRequestHandler(app.loadBuild, 'development');
  const contexts = appContextsOf(await app.loadBuild());
  handle = (request) => {
    const context = new RouterContextProvider();
    context.set(contexts.authServices, auth.services);
    context.set(contexts.rateLimiter, limiter);
    return handler(request, context);
  };
});

beforeEach(() => {
  auth = createTestAuth();
  checks = [];
  refuseLinks = false;
});

afterAll(async () => {
  await app.close();
});

const password = 'correct horse battery';

interface Visitor {
  readonly browser: Browser;
  readonly userId: string;
}

/** Signs up and in as `username`; the address is confirmed unless `verified` is false. */
async function signedIn(username: string, { verified = true } = {}): Promise<Visitor> {
  const browser = new Browser(handle);
  await browser.get('/signup');
  await browser.post('/signup', { email: `${username}@example.com`, username, password });
  const userId = auth.users.rows.find((row) => row.username === username)?.id ?? '';
  if (verified) {
    auth.users.confirmEmail(userId, new Date());
  }
  await browser.get('/login');
  await browser.post('/login', { identifier: username, password });
  await browser.get('/');
  return { browser, userId };
}

const linkForm = { targetUrl: 'https://example.com/a/long/path', alias: '', title: '' };

/** Creates a link through the form and returns its ID. */
async function createLink(visitor: Visitor, form: Record<string, string> = {}): Promise<string> {
  const response = await visitor.browser.post('/links/new', { ...linkForm, ...form });
  expect(response.status).toBe(303);
  const location = response.headers.get('location') ?? '';
  const id = /^\/links\/([0-9a-f-]+)\?created=1$/.exec(location)?.[1];
  expect(id).toBeDefined();
  return id ?? '';
}

describe('creating links', () => {
  it('creates a link and shows the short link next to the long one', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn, { title: 'Docs' });

    const [link] = auth.links.rows;
    expect(link).toMatchObject({ id, userId: finn.userId, isAlias: false, title: 'Docs' });
    const page = await (await finn.browser.get(`/links/${id}?created=1`)).text();
    expect(page).toContain('Your short link is ready.');
    expect(page).toContain(`href="http://short.localhost:5176/${link?.code ?? ''}"`);
    expect(page).toContain(`short.localhost:5176/${link?.code ?? ''}`);
    expect(page).toContain('https://example.com/a/long/path');

    const home = await (await finn.browser.get('/')).text();
    expect(home).toContain(`href="/links/${id}"`);
    expect(home).toContain('Docs');
  });

  it('takes a custom alias in lower case', async () => {
    const finn = await signedIn('finn');
    await createLink(finn, { alias: 'Launch-2027' });
    expect(auth.links.rows[0]).toMatchObject({ code: 'launch-2027', isAlias: true });
  });

  it('returns invalid input with the values and one message per field', async () => {
    const finn = await signedIn('finn');
    const response = await finn.browser.post('/links/new', {
      targetUrl: 'ftp://example.com/file',
      alias: 'no spaces',
      title: '',
    });
    expect(response.status).toBe(400);
    const page = await response.text();
    expect(page).toContain(
      'Only web addresses starting with https:// or http:// can be shortened.',
    );
    expect(page).toContain('Use 3 to 50 lowercase letters, digits or single hyphens');
    expect(page).toContain('value="ftp://example.com/file"');
    expect(page).toContain('value="no spaces"');
    // The optional fields stay open, because one of them has an error.
    expect(page).toMatch(/<details[^>]*\sopen=""/);
    // The switch keeps its state, too.
    expect(page).toMatch(/name="active"[^>]*checked=""/);
    expect(auth.links.rows).toEqual([]);
  });

  it('creates an active link unless the form asks for a paused one', async () => {
    const finn = await signedIn('finn');
    await finn.browser.post('/links/new', { ...linkForm });
    expect(auth.links.rows[0]?.status).toBe('active');
    await finn.browser.post('/links/new', { ...linkForm, activeAsked: '1' });
    expect(auth.links.rows[1]?.status).toBe('disabled');
    await finn.browser.post('/links/new', { ...linkForm, activeAsked: '1', active: '1' });
    expect(auth.links.rows[2]?.status).toBe('active');
  });

  it('reports a taken alias', async () => {
    const finn = await signedIn('finn');
    await createLink(finn, { alias: 'taken' });
    const mia = await signedIn('mia');
    const response = await mia.browser.post('/links/new', { ...linkForm, alias: 'Taken' });
    expect(response.status).toBe(400);
    expect(await response.text()).toContain('This alias is already taken. Choose another one.');
    expect(auth.links.rows).toHaveLength(1);
  });

  it.each([
    ['http://app.brand.localhost:5173/login', 'Links to this service itself cannot be shortened.'],
    ['https://www.blocked.example/x', 'Links to this domain cannot be shortened.'],
  ])('refuses %s', async (targetUrl, message) => {
    const finn = await signedIn('finn');
    const response = await finn.browser.post('/links/new', { ...linkForm, targetUrl });
    expect(response.status).toBe(400);
    expect(await response.text()).toContain(message);
    expect(auth.links.rows).toEqual([]);
  });

  it('reads the expiry in the time zone the page sent', async () => {
    const finn = await signedIn('finn');
    await createLink(finn, { expiresAt: '2099-07-01T12:00', timeZone: 'Europe/Berlin' });
    expect(auth.links.rows[0]?.expiresAt?.toISOString()).toBe('2099-07-01T10:00:00.000Z');
  });

  it('reads the expiry as UTC when the page ran without JavaScript', async () => {
    const finn = await signedIn('finn');
    await createLink(finn, { expiresAt: '2099-07-01T12:00', timeZone: 'UTC' });
    await createLink(finn, { expiresAt: '2099-07-01T12:00' });
    expect(auth.links.rows.map((row) => row.expiresAt?.toISOString())).toEqual([
      '2099-07-01T12:00:00.000Z',
      '2099-07-01T12:00:00.000Z',
    ]);
  });

  it.each([
    ['2099-02-30T12:00', 'Enter a valid date and time.'],
    ['2000-01-01T12:00', 'Choose a time in the future.'],
  ])('refuses the expiry %s', async (expiresAt, message) => {
    const finn = await signedIn('finn');
    const response = await finn.browser.post('/links/new', { ...linkForm, expiresAt });
    expect(response.status).toBe(400);
    const page = await response.text();
    expect(page).toContain(message);
    expect(page).toContain(`value="${expiresAt}"`);
    expect(auth.links.rows).toEqual([]);
  });

  it('counts every attempt against the limit of the account', async () => {
    const finn = await signedIn('finn');
    await createLink(finn);
    expect(checks).toContainEqual({ rule: 'link-create-account', subject: finn.userId });

    refuseLinks = true;
    const response = await finn.browser.post('/links/new', linkForm);
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('60');
    expect(auth.links.rows).toHaveLength(1);
  });

  it('asks unconfirmed accounts to confirm their address first', async () => {
    const finn = await signedIn('finn', { verified: false });
    const home = await (await finn.browser.get('/')).text();
    expect(home).toContain('Confirm your email address');
    expect(home).not.toContain('name="targetUrl"');

    const response = await finn.browser.post('/links/new', linkForm);
    expect(response.status).toBe(403);
    expect(auth.links.rows).toEqual([]);
  });

  it('sends visitors who are not signed in to the sign-in page', async () => {
    const response = await new Browser(handle).get('/links/00000000-0000-4000-8000-000000000000');
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      '/login?redirectTo=%2Flinks%2F00000000-0000-4000-8000-000000000000',
    );
  });
});

describe('editing links', () => {
  it('saves the target, title, state and expiry', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn, { title: 'Old' });
    const code = auth.links.rows[0]?.code;

    const response = await finn.browser.post(`/links/${id}/edit`, {
      targetUrl: 'example.org/new',
      title: 'New',
      status: 'disabled',
      expiresAt: '2099-01-01T00:00',
      timeZone: 'UTC',
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(`/links/${id}?saved=1`);
    expect(auth.links.rows[0]).toMatchObject({
      code,
      targetUrl: 'https://example.org/new',
      title: 'New',
      status: 'disabled',
      expiresAt: new Date('2099-01-01T00:00:00.000Z'),
    });
    const page = await (await finn.browser.get(`/links/${id}?saved=1`)).text();
    expect(page).toContain('Your changes are saved.');
    expect(page).toContain('Paused');
  });

  it('stays on the list when the dashboard dialog saves', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    const response = await finn.browser.post(`/links/${id}/edit`, {
      targetUrl: 'example.org/from-list',
      title: '',
      status: 'active',
      expiresAt: '',
      stay: '1',
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
    expect(auth.links.rows[0]?.targetUrl).toBe('https://example.org/from-list');
  });

  it('clears the expiry and the title when the fields are emptied', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn, { title: 'Old', expiresAt: '2099-01-01T00:00' });
    await finn.browser.post(`/links/${id}/edit`, {
      targetUrl: linkForm.targetUrl,
      title: '',
      status: 'active',
      expiresAt: '',
    });
    expect(auth.links.rows[0]).toMatchObject({ title: null, expiresAt: null, status: 'active' });
  });

  it('returns invalid input with the values', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    const response = await finn.browser.post(`/links/${id}/edit`, {
      targetUrl: 'not a url',
      title: '',
      status: 'paused',
      expiresAt: '',
    });
    expect(response.status).toBe(400);
    const page = await response.text();
    expect(page).toContain('Choose whether the link is active or paused.');
    expect(auth.links.rows[0]?.targetUrl).toBe(linkForm.targetUrl);
  });
});

describe('deleting links', () => {
  it('deletes the link once its code is typed, and retires the code', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    const code = auth.links.rows[0]?.code ?? '';

    const page = await (await finn.browser.get(`/links/${id}/delete`)).text();
    expect(page).toContain(`Type ${code} to confirm`);

    // The code with every letter in the other case: random codes can be all upper case.
    const swapped = code.replace(/[a-z]/gi, (letter) =>
      letter === letter.toUpperCase() ? letter.toLowerCase() : letter.toUpperCase(),
    );
    const wrong = await finn.browser.post(`/links/${id}/delete`, { confirm: swapped });
    expect(wrong.status).toBe(400);
    expect(await wrong.text()).toContain('Type the code exactly as shown.');
    expect(auth.links.rows).toHaveLength(1);

    const response = await finn.browser.post(`/links/${id}/delete`, { confirm: code });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/?deleted=1');
    expect(auth.links.rows).toEqual([]);
    expect(auth.links.retiredCodes.has(code)).toBe(true);
    expect(await (await finn.browser.get('/?deleted=1')).text()).toContain('The link was deleted.');
  });
});

describe('authorization', () => {
  /** Finn's link, and Mia, who must not see or change it. */
  async function foreignLink() {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    const mia = await signedIn('mia');
    return { id, finn, mia };
  }

  it.each(['', '/edit', '/delete', '/qr.svg', '?range=all'])(
    'answers the page %s of a foreign link like an unknown one',
    async (suffix) => {
      const { id, mia } = await foreignLink();
      const foreign = await mia.browser.get(`/links/${id}${suffix}`);
      const unknown = await mia.browser.get(`/links/00000000-0000-4000-8000-000000000000${suffix}`);
      const malformed = await mia.browser.get(`/links/not-an-id${suffix}`);
      expect([foreign.status, unknown.status, malformed.status]).toEqual([404, 404, 404]);
      expect(await foreign.text()).not.toContain(linkForm.targetUrl);
    },
  );

  it('changes nothing of a foreign link', async () => {
    const { id, mia } = await foreignLink();
    const before = structuredClone(auth.links.rows);
    const code = before[0]?.code ?? '';

    const edit = await mia.browser.post(`/links/${id}/edit`, {
      targetUrl: 'https://evil.example/',
      title: '',
      status: 'active',
      expiresAt: '',
    });
    const invalidEdit = await mia.browser.post(`/links/${id}/edit`, {
      targetUrl: 'x',
      status: 'nope',
    });
    const remove = await mia.browser.post(`/links/${id}/delete`, { confirm: code });
    expect([edit.status, invalidEdit.status, remove.status]).toEqual([404, 404, 404]);
    expect(auth.links.rows).toEqual(before);
  });

  it('lists only the links of the signed-in user', async () => {
    const { mia } = await foreignLink();
    const home = await (await mia.browser.get('/')).text();
    expect(home).not.toContain(linkForm.targetUrl);
    expect(home).toContain('No links yet');
  });

  it('finds no foreign link through search or filters', async () => {
    const { mia } = await foreignLink();
    await createLink(mia, { targetUrl: 'https://example.org/mine' });
    const code = auth.links.rows[0]?.code ?? '';
    for (const query of [`q=${code}`, 'q=example.com', 'status=active', 'sort=clicks']) {
      const html = await (await mia.browser.get(`/?${query}`)).text();
      expect(html, query).not.toContain(linkForm.targetUrl);
    }
  });
});

describe('dashboard', () => {
  /** The visible text of the page, without markup and React's text separators. */
  async function pageText(visitor: Visitor, path: string): Promise<string> {
    const response = await visitor.browser.get(path);
    expect(response.status).toBe(200);
    return (await response.text()).replaceAll('<!-- -->', '');
  }

  it('shows each link with its clicks in a ledger', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    auth.links.addClicks(id, new Date(), 1234);
    const html = await pageText(finn, '/');
    expect(html).toContain('1 link');
    expect(html).toContain('1,234');
    expect(html).toContain('Last 14 days');
    expect(html).toContain(`href="/links/${id}/edit"`);
  });

  it('searches, filters and sorts through the URL', async () => {
    const finn = await signedIn('finn');
    await createLink(finn, { targetUrl: 'https://example.com/spring', alias: 'spring-sale' });
    await createLink(finn, { targetUrl: 'https://example.org/autumn', alias: 'autumn-sale' });

    const found = await pageText(finn, '/?q=SPRING');
    expect(found).toContain('1 link');
    expect(found).toContain('https://example.com/spring');
    expect(found).not.toContain('https://example.org/autumn');
    expect(found).toContain('value="SPRING"');

    const paused = await pageText(finn, '/?q=spring&status=disabled');
    expect(paused).toContain('No matching links');

    const sorted = await pageText(finn, '/?sort=code');
    expect(sorted.indexOf('autumn-sale')).toBeLessThan(sorted.indexOf('spring-sale'));
    expect(sorted).toMatch(/<option value="code" selected="">/);
  });

  it('ignores invalid list options instead of failing', async () => {
    const finn = await signedIn('finn');
    await createLink(finn);
    const html = await pageText(finn, '/?status=gone&sort=random&page=-1&q=');
    expect(html).toContain('1 link');
  });

  it('pages through more than 25 links and keeps the options in the page links', async () => {
    const finn = await signedIn('finn');
    for (let index = 0; index < 26; index += 1) {
      await createLink(finn, { targetUrl: `https://example.com/page-${String(index)}` });
    }
    // Links created in the same millisecond would be ordered by their random id; space them out.
    auth.links.rows = auth.links.rows.map((row, index) => ({
      ...row,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)),
    }));
    const first = await pageText(finn, '/?sort=oldest');
    expect(first).toContain('Page 1 of 2');
    expect(first).toContain('href="/?sort=oldest&amp;page=2"');
    const second = await pageText(finn, '/?sort=oldest&page=2');
    expect(second).toContain('https://example.com/page-25');
    expect(second).toContain('href="/?sort=oldest"');
    // A page beyond the last one shows the last one.
    expect(await pageText(finn, '/?sort=oldest&page=9')).toContain('Page 2 of 2');
  });

  it('offers the QR code and editing as pages and no copy button without JavaScript', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    const html = await pageText(finn, '/');
    expect(html).toContain(`href="/links/${id}#qr"`);
    expect(html).toContain(`href="/links/${id}/edit"`);
    expect(html).toContain('href="/links/new"');
    expect(html).not.toContain('Copy short link');
    expect(html).not.toContain('Keyboard shortcuts');
  });

  it('shows the form for a new link on its own page', async () => {
    const finn = await signedIn('finn');
    const html = await pageText(finn, '/links/new');
    expect(html).toContain('Shorten a link');
    expect(html).toContain('name="targetUrl"');
  });

  it('fills in a long URL handed over by the website, escaped and only as a default', async () => {
    const finn = await signedIn('finn');
    const url = 'https://example.org/from-the-site?a=1&b="><script>alert(1)</script>';
    const html = await pageText(finn, `/links/new?url=${encodeURIComponent(`  ${url}  `)}`);
    const field = /<input[^>]*name="targetUrl"[^>]*>/.exec(html)?.[0] ?? '';
    expect(field).toContain(
      'value="https://example.org/from-the-site?a=1&amp;b=&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"',
    );
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(auth.links.rows).toHaveLength(0);
  });

  it('drops a handed-over URL that is longer than any valid target', async () => {
    const finn = await signedIn('finn');
    const url = `https://example.org/${'a'.repeat(2048)}`;
    const html = await pageText(finn, `/links/new?url=${encodeURIComponent(url)}`);
    const field = /<input[^>]*name="targetUrl"[^>]*>/.exec(html)?.[0] ?? '';
    expect(field).not.toContain('value=');
  });

  it('keeps the handed-over URL through the sign-in', async () => {
    const path = `/links/new?url=${encodeURIComponent('https://example.org/after-sign-in')}`;
    const visitor = new Browser(handle);
    const response = await visitor.get(path);
    expect(response.status).toBe(302);
    const location = response.headers.get('location') ?? '';
    expect(location).toBe(`/login?${new URLSearchParams({ redirectTo: path }).toString()}`);
    const login = await (await visitor.get(location)).text();
    expect(login).toContain(`name="redirectTo" value="${path.replaceAll('&', '&amp;')}"`);
  });
});

describe('QR code', () => {
  it('serves the QR code of the short link as SVG to its owner', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    const code = auth.links.rows[0]?.code ?? '';

    const response = await finn.browser.get(`/links/${id}/qr.svg`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
    expect(response.headers.get('content-disposition')).toBe(`inline; filename="${code}-qr.svg"`);
    expect(response.headers.get('cache-control')).toBe('private, no-cache');
    const svg = await response.text();
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    expect(svg).toContain(`<title>QR code for short.localhost:5176/${code}</title>`);
    expect(svg).not.toContain(linkForm.targetUrl);

    const download = await finn.browser.get(`/links/${id}/qr.svg?download=1`);
    expect(download.headers.get('content-disposition')).toBe(
      `attachment; filename="${code}-qr.svg"`,
    );
  });

  it('shows the QR code and its download on the page of the link', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    const page = await (await finn.browser.get(`/links/${id}`)).text();
    expect(page).toContain(`src="/links/${id}/qr.svg"`);
    expect(page).toContain(`href="/links/${id}/qr.svg?download=1"`);
    expect(page).toContain('id="qr"');
  });

  it('sends visitors who are not signed in to the sign-in page', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    const response = await new Browser(handle).get(`/links/${id}/qr.svg`);
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      `/login?redirectTo=${encodeURIComponent(`/links/${id}/qr.svg`)}`,
    );
  });
});

describe('statistics', () => {
  function click(linkId: string, minutesAgo: number, details: { country?: string } = {}) {
    auth.clicks.add({
      linkId,
      clickedAt: new Date(Date.now() - minutesAgo * 60_000),
      visitor: `visitor-${String(minutesAgo)}`,
      referrer: 'news.example.org',
      deviceType: 'mobile',
      browser: 'Firefox',
      ...details,
    });
  }

  it('shows clicks, visitors, the course and the breakdowns to the owner', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    click(id, 5, { country: 'DE' });
    click(id, 6, { country: 'DE' });
    click(id, 7);
    const response = await finn.browser.get(`/links/${id}`);
    expect(response.status).toBe(200);
    const page = await response.text();
    expect(page).toContain('Clicks per day, last 30 days');
    expect(page).toContain('Visitors, estimated');
    expect(page).toContain('Avg. per day');
    expect(page).toContain('Germany');
    expect(page).toContain('Unknown');
    expect(page).toContain('news.example.org');
    expect(page).toContain('Mobile');
    expect(page).toContain('67%');
    expect(page).toContain(`href="/links/${id}?range=24h"`);
    expect(page).toMatch(/aria-current="page"[^>]*>30 days</);
  });

  it('switches the time range through the URL and ignores unknown ranges', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    click(id, 5);
    const day = await (await finn.browser.get(`/links/${id}?range=24h`)).text();
    expect(day).toContain('Clicks per hour, last 24 hours');
    const unknown = await finn.browser.get(`/links/${id}?range=forever`);
    expect(unknown.status).toBe(200);
    expect(await unknown.text()).toContain('Clicks per day, last 30 days');
  });

  it('says so when a range has no clicks', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    click(id, 3 * 24 * 60);
    const page = await (await finn.browser.get(`/links/${id}?range=24h`)).text();
    expect(page).toContain('No clicks in this time range yet.');
    expect(page).not.toContain('role="img"');
  });

  it('keeps the old address of the statistics working', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    const response = await finn.browser.get(`/links/${id}/stats?range=7d`);
    expect(response.status).toBe(301);
    expect(response.headers.get('location')).toBe(`/links/${id}?range=7d`);
    const plain = await finn.browser.get(`/links/${id}/stats`);
    expect(plain.headers.get('location')).toBe(`/links/${id}`);
  });

  it('shows no numbers of a foreign link', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    click(id, 5, { country: 'DE' });
    const mia = await signedIn('mia');
    const response = await mia.browser.get(`/links/${id}?range=24h`);
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain('Germany');
  });

  it('sends visitors who are not signed in to the sign-in page', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    const response = await new Browser(handle).get(`/links/${id}?range=7d`);
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      `/login?redirectTo=${encodeURIComponent(`/links/${id}?range=7d`)}`,
    );
  });

  it('shows the number of links in the navigation on every page', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    await createLink(finn, { alias: 'second-one' });
    const counts = async (path: string) =>
      [
        ...(await (await finn.browser.get(path)).text()).matchAll(
          /href="\/"[^>]*>Links[^<]*<[^>]*>\s*(\d+)/g,
        ),
      ].map((match) => match[1]);
    for (const path of ['/', `/links/${id}`, '/stats', '/account']) {
      expect(await counts(path), path).toContain('2');
    }
  });

  it('renders times in the zone that an earlier visit left in a cookie', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    const first = await (await finn.browser.get(`/links/${id}`)).text();
    expect(first).toContain(' UTC</time>');
    finn.browser.cookies.set('tz', encodeURIComponent('Pacific/Kiritimati'));
    const known = await (await finn.browser.get(`/links/${id}`)).text();
    expect(known).not.toContain(' UTC</time>');
    // Anything that is not a time zone is ignored.
    finn.browser.cookies.set('tz', encodeURIComponent('not/azone'));
    expect(await (await finn.browser.get(`/links/${id}`)).text()).toContain(' UTC</time>');
  });

  it('pauses and resumes a link from its page, and not a foreign one', async () => {
    const finn = await signedIn('finn');
    const id = await createLink(finn);
    const paused = await finn.browser.post(`/links/${id}`, {
      status: 'disabled',
      range: '7d',
    });
    expect(paused.status).toBe(303);
    expect(paused.headers.get('location')).toBe(`/links/${id}?range=7d`);
    const page = await (await finn.browser.get(`/links/${id}`)).text();
    expect(page).toContain('Activate');
    await finn.browser.post(`/links/${id}`, { status: 'active' });
    expect(await (await finn.browser.get(`/links/${id}`)).text()).toContain('Deactivate');
    const mia = await signedIn('mia');
    const foreign = await mia.browser.post(`/links/${id}`, { status: 'disabled' });
    expect(foreign.status).toBe(404);
  });
});
describe('statistics overview', () => {
  function click(linkId: string, minutesAgo: number) {
    auth.clicks.add({
      linkId,
      clickedAt: new Date(Date.now() - minutesAgo * 60_000),
      visitor: `visitor-${String(minutesAgo)}`,
      referrer: 'news.example.org',
      deviceType: 'mobile',
      browser: 'Firefox',
    });
  }

  /** Finn's clicked link and Mia's, so every page can show that only one of them counts. */
  async function twoAccounts() {
    const finn = await signedIn('finn');
    const finnsLink = await createLink(finn, { title: 'Finns link' });
    const mia = await signedIn('mia');
    const miasLink = await createLink(mia, { title: 'Mias link' });
    click(finnsLink, 5);
    click(finnsLink, 6);
    click(miasLink, 7);
    return { finn, finnsLink, mia, miasLink };
  }

  it('counts only the links of the signed-in user', async () => {
    const { finn, finnsLink } = await twoAccounts();
    const response = await finn.browser.get('/stats');
    expect(response.status).toBe(200);
    const page = await response.text();
    expect(page).toContain('Clicks on all links per day, last 30 days');
    expect(page).toContain('Most clicked links');
    expect(page).toContain(`href="/links/${finnsLink}"`);
    expect(page).toContain('2 clicks');
    expect(page).not.toContain('Mias link');
    expect(page).toContain('href="/stats"');
  });

  it('switches the time range through the URL', async () => {
    const { finn } = await twoAccounts();
    const page = await (await finn.browser.get('/stats?range=24h')).text();
    expect(page).toContain('Clicks on all links per hour, last 24 hours');
  });

  it('says so when no link was clicked', async () => {
    const finn = await signedIn('finn');
    await createLink(finn);
    const page = await (await finn.browser.get('/stats')).text();
    expect(page).toContain('None of your links was clicked in this time range.');
  });

  it('sends visitors who are not signed in to the sign-in page', async () => {
    const response = await new Browser(handle).get('/stats');
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      `/login?redirectTo=${encodeURIComponent('/stats')}`,
    );
  });
});

describe('account page', () => {
  it('shows who is signed in and the way to sign out', async () => {
    const finn = await signedIn('finn');
    const response = await finn.browser.get('/account');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const html = await response.text();
    expect(html).toContain('finn@example.com');
    expect(html).toContain('action="/logout"');
  });

  it.each(['/account', '/links/new', '/?q=x'])(
    'sends visitors without a session from %s to sign in',
    async (path) => {
      const response = await new Browser(handle).get(path);
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toMatch(/^\/login/);
    },
  );
});
