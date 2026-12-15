// The admins' list of blocked domains and what it does to links, through the real server
// build with the real services on in-memory storage. Only admins get to see the list at all.
import { createRequestHandler, RouterContextProvider } from 'react-router';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { appContextsOf } from '../server/build.ts';

import { createTestAuth } from './support/auth.ts';
import { Browser } from './support/browser.ts';
import { startTestApp } from './support/test-app.ts';

import type { TestAuth } from './support/auth.ts';
import type { TestApp } from './support/test-app.ts';
import type { Link } from '@kandlink/core';
import type { RateLimiter } from '@kandlink/rate-limit';

let app: TestApp;
let auth: TestAuth;
let handle: (request: Request) => Promise<Response>;

const limiter: RateLimiter = {
  check: () => Promise.resolve({ allowed: true, remaining: 1 }),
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
});

afterAll(async () => {
  await app.close();
});

const password = 'correct horse battery';

async function signUp(username: string, role: 'user' | 'admin' = 'user'): Promise<void> {
  const browser = new Browser(handle);
  await browser.get('/signup');
  await browser.post('/signup', { email: `${username}@example.com`, username, password });
  const index = auth.users.rows.findIndex((row) => row.username === username);
  const row = auth.users.rows[index];
  if (row === undefined) {
    throw new Error('no user');
  }
  auth.users.rows[index] = { ...row, role, emailVerifiedAt: new Date() };
}

async function signIn(username: string): Promise<Browser> {
  const browser = new Browser(handle);
  await browser.get('/login');
  const response = await browser.post('/login', { identifier: username, password });
  expect(response.status).toBe(303);
  return browser;
}

async function ownLink(username: string, targetUrl: string, alias: string): Promise<Link> {
  const user = await auth.users.findByUsername(username);
  if (user === null) {
    throw new Error('no user');
  }
  return auth.services.links.create(user, { targetUrl, alias });
}

function mainOf(html: string): string {
  return /<main[\s\S]*<\/main>/.exec(html)?.[0] ?? '';
}

const entry = { intent: 'add', domain: 'https://Bad.Example/login', reason: 'phishing', note: '' };

describe('blocked domains for admins', () => {
  it('look like pages that do not exist to everyone but admins', async () => {
    await signUp('finn');
    await signUp('ada', 'admin');
    const ada = await signIn('ada');
    await ada.get('/admin/domains');
    await ada.post('/admin/domains', entry);
    const id = auth.domains.rows[0]?.id ?? '';

    const finn = await signIn('finn');
    await finn.get('/account');
    expect(await (await finn.get('/account')).text()).not.toContain('href="/admin/domains"');
    expect((await finn.get('/admin/domains')).status).toBe(404);
    expect((await finn.post('/admin/domains', { ...entry, domain: 'other.example' })).status).toBe(
      404,
    );
    expect((await finn.get(`/admin/domains/${id}/remove`)).status).toBe(404);
    expect((await finn.post(`/admin/domains/${id}/remove`, {})).status).toBe(404);
    expect(auth.domains.rows.map((row) => row.domain)).toEqual(['bad.example']);

    const visitor = new Browser(handle);
    expect((await visitor.get('/admin/domains')).status).toBe(302);
  });

  it('adds a domain, lists and finds it, and removes it after asking', async () => {
    await signUp('ada', 'admin');
    const ada = await signIn('ada');
    expect(await (await ada.get('/account')).text()).toContain('href="/admin/domains"');
    expect(mainOf(await (await ada.get('/admin/domains')).text())).toContain(
      'No domains are on the list.',
    );

    const added = await ada.post('/admin/domains', { ...entry, note: 'From report 12' });
    expect(added.status).toBe(303);
    expect(added.headers.get('location')).toBe('/admin/domains?done=added');
    const list = mainOf(await (await ada.get('/admin/domains?done=added')).text());
    expect(list).toContain('The domain is on the list.');
    expect(list).toContain('bad.example');
    expect(list).toContain('Phishing');
    expect(list).toContain('Added by ada');
    expect(list).toContain('From report 12');
    const id = auth.domains.rows[0]?.id ?? '';
    // Without JavaScript, removing asks on a page of its own.
    expect(list).toContain(`href="/admin/domains/${id}/remove"`);

    const found = mainOf(await (await ada.get('/admin/domains?q=www.shop.bad.example')).text());
    expect(found).toContain('bad.example');
    const none = mainOf(await (await ada.get('/admin/domains?q=nothing')).text());
    expect(none).toContain('No entry matches your search.');

    const confirm = mainOf(await (await ada.get(`/admin/domains/${id}/remove`)).text());
    expect(confirm).toContain('Remove bad.example?');
    const removed = await ada.post(`/admin/domains/${id}/remove`, {});
    expect(removed.status).toBe(303);
    expect(removed.headers.get('location')).toBe('/admin/domains?done=removed');
    expect(auth.domains.rows).toEqual([]);
    expect((await ada.get(`/admin/domains/${id}/remove`)).status).toBe(404);
    expect((await ada.post(`/admin/domains/${id}/remove`, {})).status).toBe(404);
    expect((await ada.get('/admin/domains/not-a-uuid/remove')).status).toBe(404);
  });

  it('shows what is wrong with the input and keeps it', async () => {
    await signUp('ada', 'admin');
    const ada = await signIn('ada');
    await ada.get('/admin/domains');
    const empty = await ada.post('/admin/domains', {
      intent: 'add',
      domain: '',
      reason: '',
      note: '',
    });
    expect(empty.status).toBe(400);
    const page = mainOf(await empty.text());
    expect(page).toContain('Enter a domain.');
    expect(page).toContain('Choose a reason.');

    const own = await ada.post('/admin/domains', { ...entry, domain: 'short.localhost' });
    expect(mainOf(await own.text())).toContain('This domain belongs to this service.');
    const invalid = await ada.post('/admin/domains', { ...entry, domain: 'localhost' });
    const invalidPage = mainOf(await invalid.text());
    expect(invalidPage).toContain('Enter a domain like example.com.');
    expect(invalidPage).toContain('name="domain" value="localhost"');

    await ada.post('/admin/domains', entry);
    const twice = await ada.post('/admin/domains', entry);
    expect(twice.status).toBe(400);
    expect(mainOf(await twice.text())).toContain('This domain is already on the list.');
    expect(auth.domains.rows).toHaveLength(1);
    expect((await ada.post('/admin/domains', { intent: 'other' })).status).toBe(400);
  });
});

describe('links to a blocked domain', () => {
  it('are refused when new, blocked for their owner and shown to admins', async () => {
    await signUp('finn');
    await signUp('ada', 'admin');
    const link = await ownLink('finn', 'https://shop.bad.example/offer', 'cheap-offer');
    const ada = await signIn('ada');
    await ada.get('/admin/domains');
    await ada.post('/admin/domains', entry);

    const finn = await signIn('finn');
    await finn.get('/links/new');
    const refused = await finn.post('/links/new', {
      targetUrl: 'https://bad.example/other',
      alias: '',
      title: '',
    });
    expect(refused.status).toBe(400);
    expect(mainOf(await refused.text())).toContain('Links to this domain cannot be shortened.');

    const page = mainOf(await (await finn.get(`/links/${link.id}`)).text());
    expect(page).toContain('This link is blocked');
    expect(page).toContain('We blocked the domain it points to');
    expect(page).not.toContain(`href="/links/${link.id}/edit"`);
    expect(page).toContain(`href="/links/${link.id}/delete"`);
    const edit = await finn.get(`/links/${link.id}/edit`);
    expect(edit.status).toBe(302);
    expect(edit.headers.get('location')).toBe(`/links/${link.id}`);
    const list = mainOf(await (await finn.get('/?status=blocked')).text());
    expect(list).toContain('cheap-offer');

    const details = mainOf(await (await ada.get('/admin?code=cheap-offer')).text());
    expect(details).toContain('The domain of the long URL is on the blocklist');
    expect(details).toContain('href="/admin/domains?q=shop.bad.example"');
    // The link itself is not blocked: an admin can still block it on its own.
    expect(details).toContain('Block this link');

    const id = auth.domains.rows[0]?.id ?? '';
    await ada.get(`/admin/domains/${id}/remove`);
    await ada.post(`/admin/domains/${id}/remove`, {});
    const again = mainOf(await (await finn.get(`/links/${link.id}`)).text());
    expect(again).not.toContain('This link is blocked');
    expect(again).toContain(`href="/links/${link.id}/edit"`);
  });
});
