// The admin area: finding, blocking and unblocking links, through the real server build with
// the real services on in-memory storage. Only admins get to see it at all.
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

async function signUp(username: string, role: 'user' | 'admin' = 'user'): Promise<string> {
  const browser = new Browser(handle);
  await browser.get('/signup');
  await browser.post('/signup', { email: `${username}@example.com`, username, password });
  const index = auth.users.rows.findIndex((row) => row.username === username);
  const row = auth.users.rows[index];
  if (row === undefined) {
    throw new Error('no user');
  }
  auth.users.rows[index] = { ...row, role, emailVerifiedAt: new Date() };
  return row.id;
}

async function signIn(username: string): Promise<Browser> {
  const browser = new Browser(handle);
  await browser.get('/login');
  const response = await browser.post('/login', { identifier: username, password });
  expect(response.status).toBe(303);
  return browser;
}

async function ownLink(username: string): Promise<Link> {
  const user = await auth.users.findByUsername(username);
  if (user === null) {
    throw new Error('no user');
  }
  return auth.services.links.create(user, {
    targetUrl: 'https://phish.example/login',
    alias: 'free-prize',
  });
}

function mainOf(html: string): string {
  return /<main[\s\S]*<\/main>/.exec(html)?.[0] ?? '';
}

describe('admin area', () => {
  it('looks like a page that does not exist to everyone but admins', async () => {
    await signUp('finn');
    const finn = await signIn('finn');
    // The account page hands out the form token, so the post below passes the CSRF check.
    expect(await (await finn.get('/account')).text()).not.toContain('href="/admin"');
    expect((await finn.get('/admin')).status).toBe(404);
    expect((await finn.get('/admin?code=free-prize')).status).toBe(404);
    expect(
      (await finn.post('/admin', { intent: 'block', linkId: 'x', code: 'x', reason: 'spam' }))
        .status,
    ).toBe(404);

    const anonymous = await new Browser(handle).get('/admin');
    expect(anonymous.status).toBe(302);
  });

  it('finds a link by its short link or code and shows whose it is', async () => {
    await signUp('finn');
    await signUp('ada', 'admin');
    await ownLink('finn');
    const ada = await signIn('ada');
    expect(await (await ada.get('/account')).text()).toContain('href="/admin"');

    for (const input of [
      'free-prize',
      'short.localhost:5176/free-prize',
      'http://short.localhost:5176/free-prize',
    ]) {
      const page = mainOf(await (await ada.get(`/admin?code=${encodeURIComponent(input)}`)).text());
      expect(page).toContain('https://phish.example/login');
      expect(page).toContain('finn');
      expect(page).toContain('Block this link');
    }
    expect(mainOf(await (await ada.get('/admin?code=nothing-here')).text())).toContain(
      'There is no link with this code.',
    );
    expect(mainOf(await (await ada.get('/admin?code=+')).text())).toContain(
      'Enter a short link or code.',
    );
  });

  it('blocks a link with a reason, tells its owner and lifts the block again', async () => {
    const finnId = await signUp('finn');
    await signUp('ada', 'admin');
    const link = await ownLink('finn');
    const ada = await signIn('ada');
    await ada.get('/admin?code=free-prize');

    const missing = await ada.post('/admin?code=free-prize', {
      intent: 'block',
      linkId: link.id,
      code: link.code,
      reason: '',
      note: '',
    });
    expect(missing.status).toBe(400);
    expect(mainOf(await missing.text())).toContain('Choose a reason.');

    const blocked = await ada.post('/admin?code=free-prize', {
      intent: 'block',
      linkId: link.id,
      code: link.code,
      reason: 'phishing',
      note: 'Copies a bank login',
    });
    expect(blocked.status).toBe(303);
    expect(blocked.headers.get('location')).toBe('/admin?code=free-prize&done=blocked');
    expect(auth.links.rows[0]).toMatchObject({ blockReason: 'phishing' });
    expect(auth.linkCache.invalidated).toContain('free-prize');
    expect(auth.mail.requests.at(-1)).toEqual({
      kind: 'link_blocked',
      userId: finnId,
      locale: 'en',
      linkId: link.id,
    });
    const page = mainOf(await (await ada.get('/admin?code=free-prize&done=blocked')).text());
    expect(page).toContain('The link is blocked.');
    expect(page).toContain('Blocked by ada: Phishing');
    expect(page).toContain('Copies a bank login');
    expect(page).toContain('Lift the block');

    const again = await ada.post('/admin?code=free-prize', {
      intent: 'block',
      linkId: link.id,
      code: link.code,
      reason: 'spam',
      note: '',
    });
    expect(again.status).toBe(409);

    const unblocked = await ada.post('/admin?code=free-prize', {
      intent: 'unblock',
      linkId: link.id,
      code: link.code,
      note: '',
    });
    expect(unblocked.status).toBe(303);
    expect(auth.links.rows[0]).toMatchObject({ blockedAt: null, blockReason: null });
    expect(auth.mail.requests.at(-1)).toMatchObject({ kind: 'link_unblocked', linkId: link.id });
  });
});

describe('a blocked link for its owner', () => {
  it('says why it is blocked, offers no editing and can still be deleted', async () => {
    await signUp('finn');
    await signUp('ada', 'admin');
    const link = await ownLink('finn');
    const ada = await signIn('ada');
    await ada.get('/admin?code=free-prize');
    await ada.post('/admin?code=free-prize', {
      intent: 'block',
      linkId: link.id,
      code: link.code,
      reason: 'malware',
      note: '',
    });

    const finn = await signIn('finn');
    const page = mainOf(await (await finn.get(`/links/${link.id}`)).text());
    expect(page).toContain('This link is blocked');
    expect(page).toContain('Malware');
    expect(page).not.toContain(`href="/links/${link.id}/edit"`);
    expect(page).toContain(`href="/links/${link.id}/delete"`);

    const edit = await finn.get(`/links/${link.id}/edit`);
    expect(edit.status).toBe(302);
    expect(edit.headers.get('location')).toBe(`/links/${link.id}`);

    const list = mainOf(await (await finn.get('/?status=blocked')).text());
    expect(list).toContain('free-prize');
    expect(list).not.toContain(`href="/links/${link.id}/edit"`);
  });
});
