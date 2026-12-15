// The account pages: changing the password and signing out other devices, through the real
// server build with the real account and session services on in-memory storage.
import { createEmailChangeMails, verifyPassword } from '@kandlink/core';
import { preferenceCookieNames } from '@kandlink/i18n';
import { createRequestHandler, RouterContextProvider } from 'react-router';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { appContextsOf } from '../server/build.ts';

import { createTestAuth } from './support/auth.ts';
import { Browser } from './support/browser.ts';
import { startTestApp } from './support/test-app.ts';

import type { TestAuth } from './support/auth.ts';
import type { TestApp } from './support/test-app.ts';
import type { BreachedPasswordCheck } from '@kandlink/core';
import type { RateLimitDecision, RateLimiter, RateLimitRule } from '@kandlink/rate-limit';

let app: TestApp;
let auth: TestAuth;
let handle: (request: Request) => Promise<Response>;
let breached: Set<string>;
/** Rate limit checks of the last requests, and which rule to refuse. */
let checks: { rule: string; subject: string }[];
let refuse: string | null;

const breachedPasswords: BreachedPasswordCheck = {
  isBreached: (password) => Promise.resolve(breached.has(password)),
};

const limiter: RateLimiter = {
  check(rule: RateLimitRule, subject: string) {
    checks.push({ rule: rule.name, subject });
    const decision: RateLimitDecision =
      rule.name === refuse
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
  breached = new Set();
  auth = createTestAuth(breachedPasswords);
  checks = [];
  refuse = null;
});

afterAll(async () => {
  await app.close();
});

/** The test app runs over http, so the cookie has no `__Host-` prefix. */
const sessionCookieName = 'session';
const password = 'correct horse battery';
const newPassword = 'a much better passphrase';
const firefox =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0';
const iphone =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';

async function signUp(username: string): Promise<string> {
  const browser = new Browser(handle);
  await browser.get('/signup');
  await browser.post('/signup', { email: `${username}@example.com`, username, password });
  const userId = auth.users.rows.find((row) => row.username === username)?.id ?? '';
  auth.users.confirmEmail(userId, new Date());
  return userId;
}

/** A new browser, signed in as `username`, on the device `userAgent` describes. */
async function signIn(username: string, userAgent?: string, secret = password): Promise<Browser> {
  const browser = new Browser(handle);
  browser.userAgent = userAgent;
  await browser.get('/login');
  const response = await browser.post('/login', { identifier: username, password: secret });
  expect(response.status).toBe(303);
  return browser;
}

/** Whether the browser's session still counts: the account page renders instead of a redirect. */
async function isSignedIn(browser: Browser): Promise<boolean> {
  return (await browser.get('/account')).status === 200;
}

/** The visible content of a page, without the per-request nonces and data. */
function mainOf(html: string): string {
  return /<main[\s\S]*<\/main>/.exec(html)?.[0] ?? '';
}

function sessionHandles(html: string): string[] {
  return [...html.matchAll(/name="session" value="([^"]+)"/g)].map((match) => match[1] ?? '');
}

describe('the account overview', () => {
  it('links to the password and device pages and counts the devices', async () => {
    await signUp('finn');
    const laptop = await signIn('finn', firefox);
    await signIn('finn', iphone);
    const html = await (await laptop.get('/account')).text();
    expect(html).toContain('href="/account/password"');
    expect(html).toContain('href="/account/sessions"');
    expect(html).toContain('Signed in on 2 devices.');
  });

  it.each(['/account', '/account/password', '/account/sessions'])(
    'sends visitors who are not signed in from %s to the sign-in page',
    async (path) => {
      const response = await new Browser(handle).get(path);
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe(
        `/login?redirectTo=${encodeURIComponent(path)}`,
      );
    },
  );
});

describe('changing the password', () => {
  it('replaces the password, signs out every other device and keeps this one signed in', async () => {
    const finnId = await signUp('finn');
    await signUp('mia');
    const laptop = await signIn('finn', firefox);
    const phone = await signIn('finn', iphone);
    const mia = await signIn('mia');
    const before = laptop.cookies.get(sessionCookieName);
    await laptop.get('/account/password');

    const response = await laptop.post('/account/password', {
      currentPassword: password,
      newPassword,
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/account?password=changed');
    // A fresh session: the old cookie is worthless now, like every other session.
    expect(laptop.cookies.get(sessionCookieName)).not.toBe(before);
    const account = await laptop.get('/account?password=changed');
    expect(account.status).toBe(200);
    expect(await account.text()).toContain(
      'Your password is changed. Every other device is signed out.',
    );

    expect(await isSignedIn(phone)).toBe(false);
    expect(await isSignedIn(mia)).toBe(true);
    const finn = auth.users.rows.find((row) => row.id === finnId);
    expect(await verifyPassword(finn?.passwordHash ?? '', newPassword)).toMatchObject({
      valid: true,
    });
    expect(auth.mail.requests.filter((mail) => mail.kind === 'password_changed')).toEqual([
      { kind: 'password_changed', userId: finnId, locale: 'en' },
    ]);
    expect(checks).toContainEqual({ rule: 'password-change-account', subject: finnId });

    // The new password signs in, the old one does not.
    await signIn('finn', undefined, newPassword);
    const old = new Browser(handle);
    await old.get('/login');
    expect((await old.post('/login', { identifier: 'finn', password })).status).toBe(400);
  });

  it('writes the notice in the language of the form', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    browser.cookies.set(preferenceCookieNames.locale, 'de');
    await browser.get('/account/password');
    await browser.post('/account/password', { currentPassword: password, newPassword });
    expect(auth.mail.requests.at(-1)).toMatchObject({ kind: 'password_changed', locale: 'de' });
  });

  it('asks for both fields', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    await browser.get('/account/password');
    const response = await browser.post('/account/password', {
      currentPassword: '',
      newPassword: '',
    });
    expect(response.status).toBe(400);
    const html = await response.text();
    expect(html).toContain('Enter your current password.');
    expect(html).toContain('Enter a new password.');
    expect(checks.map((check) => check.rule)).not.toContain('password-change-account');
  });

  it('refuses a wrong current password and changes nothing', async () => {
    const finnId = await signUp('finn');
    const browser = await signIn('finn');
    const phone = await signIn('finn', iphone);
    const hash = auth.users.rows[0]?.passwordHash;
    await browser.get('/account/password');

    const response = await browser.post('/account/password', {
      currentPassword: 'not my password',
      newPassword,
    });
    expect(response.status).toBe(400);
    expect(await response.text()).toContain('The current password is not correct.');
    expect(auth.users.rows[0]?.passwordHash).toBe(hash);
    expect(await isSignedIn(phone)).toBe(true);
    expect(auth.mail.requests.map((mail) => mail.kind)).not.toContain('password_changed');
    // Counted like a failed sign-in: every attempt uses up the account's budget.
    expect(checks).toContainEqual({ rule: 'password-change-account', subject: finnId });
  });

  it('applies the rules of sign-up to the new password', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    await browser.get('/account/password');

    const short = await browser.post('/account/password', {
      currentPassword: password,
      newPassword: 'short',
    });
    expect(short.status).toBe(400);
    expect(await short.text()).toContain('at least');

    breached.add(newPassword);
    const leaked = await browser.post('/account/password', {
      currentPassword: password,
      newPassword,
    });
    expect(leaked.status).toBe(400);
    expect(await leaked.text()).toContain('data breach');
    expect(auth.mail.requests.map((mail) => mail.kind)).not.toContain('password_changed');
  });

  it('stops when the account used up its attempts', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    const hash = auth.users.rows[0]?.passwordHash;
    await browser.get('/account/password');
    refuse = 'password-change-account';
    const response = await browser.post('/account/password', {
      currentPassword: password,
      newPassword,
    });
    expect(response.status).toBe(429);
    expect(auth.users.rows[0]?.passwordHash).toBe(hash);
  });

  it('refuses a form without a valid CSRF token', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    const hash = auth.users.rows[0]?.passwordHash;
    await browser.get('/account/password');
    browser.token = '';
    const response = await browser.post('/account/password', {
      currentPassword: password,
      newPassword,
    });
    expect(response.status).toBe(403);
    expect(auth.users.rows[0]?.passwordHash).toBe(hash);
  });
});

describe('signed-in devices', () => {
  it('lists the devices with this one first and no secrets', async () => {
    await signUp('finn');
    const laptop = await signIn('finn', firefox);
    await signIn('finn', iphone);
    await signIn('finn', 'curl/8.17.0');
    const html = await (await laptop.get('/account/sessions')).text();

    const order = ['Firefox · macOS', 'This device', 'Safari · iOS'].map((text) =>
      html.indexOf(text),
    );
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html).toContain('Unknown device');
    // A form for each other device, none for this one.
    expect(sessionHandles(html)).toHaveLength(2);
    for (const session of auth.sessions.rows.values()) {
      expect(html).not.toContain(session.id.toString('hex'));
      expect(html).not.toContain(session.id.toString('base64url'));
    }
    expect(html).not.toContain(laptop.cookies.get(sessionCookieName) ?? '-');
  });

  it('signs out one other device', async () => {
    await signUp('finn');
    const laptop = await signIn('finn', firefox);
    const phone = await signIn('finn', iphone);
    const [handleOfPhone] = sessionHandles(await (await laptop.get('/account/sessions')).text());

    const response = await laptop.post('/account/sessions', {
      intent: 'end',
      session: handleOfPhone ?? '',
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/account/sessions?done=ended');
    expect(await isSignedIn(phone)).toBe(false);
    expect(await isSignedIn(laptop)).toBe(true);
    const html = await (await laptop.get('/account/sessions?done=ended')).text();
    expect(html).toContain('The device is signed out.');
    expect(html).toContain('No other device is signed in.');
  });

  it("cannot sign out someone else's device", async () => {
    await signUp('finn');
    await signUp('mia');
    const finn = await signIn('finn');
    const mia = await signIn('mia', firefox);
    await signIn('mia', iphone);
    const [handleOfMia] = sessionHandles(await (await mia.get('/account/sessions')).text());

    await finn.get('/account/sessions');
    const response = await finn.post('/account/sessions', {
      intent: 'end',
      session: handleOfMia ?? '',
    });
    expect(response.headers.get('location')).toBe('/account/sessions?done=missing');
    expect(auth.sessions.rows.size).toBe(3);
    expect(await isSignedIn(mia)).toBe(true);
  });

  it('answers an unknown handle like one that already ended', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    await browser.get('/account/sessions');
    const response = await browser.post('/account/sessions', { intent: 'end', session: 'nope' });
    expect(response.headers.get('location')).toBe('/account/sessions?done=missing');
    expect(await (await browser.get('/account/sessions?done=missing')).text()).toContain(
      'This device was already signed out.',
    );
  });

  it('signs out every other device and keeps this one', async () => {
    await signUp('finn');
    await signUp('mia');
    const laptop = await signIn('finn', firefox);
    const phone = await signIn('finn', iphone);
    const tablet = await signIn('finn');
    const mia = await signIn('mia');
    await laptop.get('/account/sessions');

    const response = await laptop.post('/account/sessions', { intent: 'others' });
    expect(response.headers.get('location')).toBe('/account/sessions?done=others');
    expect(await isSignedIn(laptop)).toBe(true);
    expect(await isSignedIn(phone)).toBe(false);
    expect(await isSignedIn(tablet)).toBe(false);
    expect(await isSignedIn(mia)).toBe(true);
  });

  it('refuses an unknown intent and a missing CSRF token', async () => {
    await signUp('finn');
    const laptop = await signIn('finn');
    const phone = await signIn('finn', iphone);
    await laptop.get('/account/sessions');
    expect((await laptop.post('/account/sessions', { intent: 'all' })).status).toBe(400);

    laptop.token = '';
    expect((await laptop.post('/account/sessions', { intent: 'others' })).status).toBe(403);
    expect(await isSignedIn(phone)).toBe(true);
  });
});

describe('changing the username', () => {
  it('renames the account; the new name signs in and the old one is free', async () => {
    const finnId = await signUp('finn');
    const browser = await signIn('finn');
    await browser.get('/account/username');
    const response = await browser.post('/account/username', { username: ' Finn_Renamed ' });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/account?username=changed');
    expect(auth.users.rows.find((row) => row.id === finnId)?.username).toBe('finn_renamed');
    expect(checks).toContainEqual({ rule: 'username-change-account', subject: finnId });
    const html = await (await browser.get('/account?username=changed')).text();
    expect(html).toContain('Your username is changed.');
    expect(html).toContain('finn_renamed');
    await signIn('finn_renamed');
    // The old name can be taken by someone else right away.
    const someone = new Browser(handle);
    await someone.get('/signup');
    await someone.post('/signup', { email: 'someone@example.com', username: 'finn', password });
    expect(auth.users.rows.map((row) => row.username)).toEqual(['finn_renamed', 'finn']);
  });

  it('applies the rules of sign-up and keeps the entry', async () => {
    await signUp('finn');
    await signUp('mia');
    const browser = await signIn('finn');
    await browser.get('/account/username');
    const taken = await browser.post('/account/username', { username: 'Mia' });
    expect(taken.status).toBe(400);
    const html = await taken.text();
    expect(html).toContain('value="Mia"');
    expect(html).toContain('This username is already taken.');
    const empty = await browser.post('/account/username', { username: ' ' });
    expect(await empty.text()).toContain('Enter a username.');
    expect(auth.users.rows[0]?.username).toBe('finn');
  });

  it('refuses a form without a valid CSRF token', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    await browser.get('/account/username');
    browser.token = '';
    expect((await browser.post('/account/username', { username: 'other' })).status).toBe(403);
    expect(auth.users.rows[0]?.username).toBe('finn');
  });
});

describe('changing the email address', () => {
  const mails = () =>
    createEmailChangeMails({
      changes: auth.emailChanges,
      tokens: auth.tokens,
      confirmUrl: (token) => `/confirm-email-change?token=${token}`,
      signInUrl: '/login',
    });

  /** The link of the email change mail last queued for the user, as the outbox would send it. */
  async function linkFor(userId: string, stage: 'old' | 'new'): Promise<string> {
    const user = auth.users.byId(userId);
    if (user === undefined) {
      throw new Error('no user');
    }
    const content =
      stage === 'old'
        ? await mails().prepare.email_change_old(user, crypto.randomUUID())
        : await mails().prepare.email_change_new(user, crypto.randomUUID());
    return content?.confirmUrl ?? '';
  }

  async function requestChange(browser: Browser, form: Record<string, string>) {
    await browser.get('/account/email');
    return browser.post('/account/email', { intent: 'request', ...form });
  }

  it('changes the address after the old and then the new address confirmed', async () => {
    const finnId = await signUp('finn');
    const browser = await signIn('finn');
    const response = await requestChange(browser, {
      newEmail: 'finn@new.example',
      currentPassword: password,
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/account/email?done=requested');
    expect(checks).toContainEqual({ rule: 'email-change-account', subject: finnId });
    const page = await (await browser.get('/account/email?done=requested')).text();
    expect(page).toContain('We sent a link to your current address finn@example.com.');
    expect(page).toContain('finn@new.example');
    expect(auth.mail.requests.at(-1)).toEqual({
      kind: 'email_change_old',
      userId: finnId,
      locale: 'en',
    });

    // The links work without signing in: they prove access to the inbox.
    const stranger = new Browser(handle);
    const oldLink = await linkFor(finnId, 'old');
    const opened = await (await stranger.get(oldLink)).text();
    expect(opened).toContain('Confirm the change');
    const token = new URL(oldLink, 'http://x').searchParams.get('token') ?? '';
    const agreed = await stranger.post('/confirm-email-change', { token });
    expect(await agreed.text()).toContain('Almost done');
    expect(auth.users.byId(finnId)?.email).toBe('finn@example.com');

    const newLink = await linkFor(finnId, 'new');
    expect(await (await stranger.get(newLink)).text()).toContain('Confirm your new address');
    const newToken = new URL(newLink, 'http://x').searchParams.get('token') ?? '';
    const done = await stranger.post('/confirm-email-change', { token: newToken });
    expect(await done.text()).toContain('Email address changed');
    expect(auth.users.byId(finnId)?.email).toBe('finn@new.example');
    expect(auth.mail.requests.at(-1)).toEqual({
      kind: 'email_changed',
      userId: finnId,
      locale: 'en',
      recipient: 'finn@example.com',
    });

    const used = await stranger.post('/confirm-email-change', { token: newToken });
    expect(used.status).toBe(400);
    expect(await used.text()).toContain('This link no longer works');
    expect(await (await stranger.get(newLink)).text()).toContain('This link no longer works');
  });

  it('answers a taken address exactly like a free one', async () => {
    const finnId = await signUp('finn');
    await signUp('mia');
    auth.users.update(finnId, { emailVerifiedAt: null });
    const browser = await signIn('finn');
    const taken = await requestChange(browser, {
      newEmail: 'MIA@example.com',
      currentPassword: password,
    });
    const takenPage = await (await browser.get('/account/email?done=requested')).text();
    await browser.post('/account/email', { intent: 'cancel' });
    const free = await requestChange(browser, {
      newEmail: 'nobody@example.com',
      currentPassword: password,
    });
    const freePage = await (await browser.get('/account/email?done=requested')).text();
    expect(taken.status).toBe(free.status);
    expect(taken.headers.get('location')).toBe(free.headers.get('location'));
    expect(mainOf(takenPage).replace('MIA@example.com', 'X')).toBe(
      mainOf(freePage).replace('nobody@example.com', 'X'),
    );
    // Only the owner of the taken address learns about it, by mail.
    expect(auth.mail.requests.map((request) => request.kind)).toEqual([
      'email_verification',
      'email_verification',
      'email_change_taken',
      'email_change_new',
    ]);
  });

  it('asks for both fields, the right password and a different, valid address', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    const empty = await requestChange(browser, { newEmail: '', currentPassword: '' });
    expect(empty.status).toBe(400);
    const emptyHtml = await empty.text();
    expect(emptyHtml).toContain('Enter your new email address.');
    expect(emptyHtml).toContain('Enter your current password.');

    const wrong = await requestChange(browser, {
      newEmail: 'finn@new.example',
      currentPassword: 'not my password',
    });
    const wrongHtml = await wrong.text();
    expect(wrongHtml).toContain('The current password is not correct.');
    expect(wrongHtml).toContain('value="finn@new.example"');

    const same = await requestChange(browser, {
      newEmail: 'FINN@example.com',
      currentPassword: password,
    });
    expect(await same.text()).toContain('This is already your email address.');
    const invalid = await requestChange(browser, { newEmail: 'nope', currentPassword: password });
    expect(await invalid.text()).toContain('Enter a valid email address');
    expect(auth.mail.requests.map((request) => request.kind)).toEqual(['email_verification']);
  });

  it('cancels a pending change; its link stops working', async () => {
    const finnId = await signUp('finn');
    const browser = await signIn('finn');
    await requestChange(browser, { newEmail: 'finn@new.example', currentPassword: password });
    const link = await linkFor(finnId, 'old');
    const cancelled = await browser.post('/account/email', { intent: 'cancel' });
    expect(cancelled.headers.get('location')).toBe('/account/email?done=cancelled');
    const page = await (await browser.get('/account/email?done=cancelled')).text();
    expect(page).toContain('The change is cancelled.');
    expect(page).not.toContain('Change in progress');
    expect(await (await new Browser(handle).get(link)).text()).toContain(
      'This link no longer works',
    );
  });

  it('stops when the account used up its attempts', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    refuse = 'email-change-account';
    const response = await requestChange(browser, {
      newEmail: 'finn@new.example',
      currentPassword: password,
    });
    expect(response.status).toBe(429);
    expect(auth.emailChanges.rows.size).toBe(0);
  });

  it('refuses forms without a valid CSRF token, also on the confirmation page', async () => {
    const finnId = await signUp('finn');
    const browser = await signIn('finn');
    await browser.get('/account/email');
    browser.token = '';
    const response = await browser.post('/account/email', {
      intent: 'request',
      newEmail: 'finn@new.example',
      currentPassword: password,
    });
    expect(response.status).toBe(403);

    const owner = await signIn('finn');
    await requestChange(owner, { newEmail: 'finn@new.example', currentPassword: password });
    const link = await linkFor(finnId, 'old');
    const stranger = new Browser(handle);
    await stranger.get(link);
    stranger.token = '';
    const token = new URL(link, 'http://x').searchParams.get('token') ?? '';
    expect((await stranger.post('/confirm-email-change', { token })).status).toBe(403);
    expect(auth.emailChanges.rows.get(finnId)?.stage).toBe('confirm_old');
  });

  it('shows a malformed or unknown link as dead', async () => {
    const html = await (await new Browser(handle).get('/confirm-email-change?token=abc')).text();
    expect(html).toContain('This link no longer works');
  });
});

/** The parts of the downloaded file these tests look at. */
const exportedData = z.object({
  account: z.object({ username: z.string(), email: z.string() }),
  links: z.array(
    z.object({
      targetUrl: z.string(),
      shortUrl: z.string(),
      days: z.array(z.object({ day: z.string(), clicks: z.number() })),
    }),
  ),
  sessions: z.array(z.object({ current: z.boolean(), device: z.string().nullable() })),
});

describe('downloading the data', () => {
  it('sends the own account, links and devices as a JSON file without secrets', async () => {
    const finnId = await signUp('finn');
    await signUp('mia');
    const browser = await signIn('finn', firefox);
    await signIn('finn', iphone);
    const mia = await signIn('mia');
    await browser.get('/links/new');
    await browser.post('/links/new', { targetUrl: 'https://example.org/finn' });
    await mia.get('/links/new');
    await mia.post('/links/new', { targetUrl: 'https://example.org/mia' });
    const ownLink = auth.links.rows.find((link) => link.userId === finnId);
    auth.clicks.add({
      linkId: ownLink?.id ?? '',
      clickedAt: new Date(Date.UTC(2026, 11, 1, 9)),
      visitor: 'visitor-hash-secret',
      country: 'DE',
    });
    await browser.get('/account');

    const response = await browser.post('/account/export', {});

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('content-disposition')).toMatch(
      /^attachment; filename="[a-z0-9-]+-data-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
    const text = await response.text();
    const exported = exportedData.parse(JSON.parse(text));
    expect(exported.account).toMatchObject({ username: 'finn', email: 'finn@example.com' });
    expect(exported.links).toHaveLength(1);
    expect(exported.links[0]).toMatchObject({
      targetUrl: 'https://example.org/finn',
      shortUrl: `http://short.localhost/${ownLink?.code ?? ''}`,
      days: [{ day: '2026-12-01', clicks: 1 }],
    });
    expect(exported.sessions).toHaveLength(2);
    expect(exported.sessions.filter((session) => session.current)).toHaveLength(1);
    const hash = auth.users.rows.find((row) => row.id === finnId)?.passwordHash ?? '';
    expect(text).not.toContain(hash);
    expect(text).not.toContain(browser.cookies.get(sessionCookieName) ?? 'no cookie');
    expect(text).not.toContain('visitor-hash-secret');
    expect(text).not.toContain('example.org/mia');
    expect(checks).toContainEqual({ rule: 'data-export-account', subject: finnId });
  });

  it('is offered on the account page as a form that leaves the page as it is', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    const html = mainOf(await (await browser.get('/account')).text());
    expect(html).toContain('action="/account/export"');
    expect(html).toContain('href="/account/delete"');
  });

  it('stops when the account used up its downloads', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    await browser.get('/account');
    refuse = 'data-export-account';
    expect((await browser.post('/account/export', {})).status).toBe(429);
  });

  it('refuses a missing CSRF token, visitors who are not signed in and plain visits', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    await browser.get('/account');
    browser.token = '';
    expect((await browser.post('/account/export', {})).status).toBe(403);

    const visitor = new Browser(handle);
    await visitor.get('/login');
    const anonymous = await visitor.post('/account/export', {});
    expect(anonymous.status).toBe(302);
    expect(anonymous.headers.get('location')).toMatch(/^\/login\?redirectTo=/);

    const visit = await browser.get('/account/export');
    expect(visit.status).toBe(302);
    expect(visit.headers.get('location')).toBe('/account');
  });
});

describe('deleting the account', () => {
  async function deleteAs(browser: Browser, form: Record<string, string>) {
    await browser.get('/account/delete');
    return browser.post('/account/delete', form);
  }

  it('deletes the account and its links, signs out everywhere and sends a notice', async () => {
    const finnId = await signUp('finn');
    const miaId = await signUp('mia');
    const laptop = await signIn('finn', firefox);
    const phone = await signIn('finn', iphone);
    const mia = await signIn('mia');
    await laptop.get('/links/new');
    await laptop.post('/links/new', { targetUrl: 'https://example.org/finn' });
    await mia.get('/links/new');
    await mia.post('/links/new', { targetUrl: 'https://example.org/mia' });
    const code = auth.links.rows.find((link) => link.userId === finnId)?.code ?? '';
    auth.mail.requests.length = 0;
    laptop.cookies.set(preferenceCookieNames.locale, 'de');
    await laptop.get('/account/delete');

    const response = await laptop.post('/account/delete', { confirmUsername: 'finn', password });

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/login?account=deleted');
    expect(laptop.cookies.has(sessionCookieName)).toBe(false);
    expect(auth.users.rows.map((row) => row.id)).toEqual([miaId]);
    expect(auth.links.rows.map((link) => link.userId)).toEqual([miaId]);
    expect(auth.links.retiredCodes.has(code)).toBe(true);
    expect(auth.linkCache.invalidated).toEqual([code]);
    expect(auth.mail.requests).toEqual([
      { kind: 'account_deleted', userId: null, locale: 'de', recipient: 'finn@example.com' },
    ]);
    expect(await isSignedIn(phone)).toBe(false);
    expect(await isSignedIn(mia)).toBe(true);
    expect(checks).toContainEqual({ rule: 'account-delete-account', subject: finnId });

    const login = await laptop.get('/login?account=deleted');
    expect(await login.text()).toContain('Dein Konto wurde gelöscht');
    const again = new Browser(handle);
    await again.get('/login');
    expect((await again.post('/login', { identifier: 'finn', password })).status).toBe(400);
  });

  it('asks for both fields', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    const response = await deleteAs(browser, { confirmUsername: ' ', password: '' });
    expect(response.status).toBe(400);
    const html = await response.text();
    expect(html).toContain('Type your username.');
    expect(html).toContain('Enter your password.');
    expect(auth.users.rows).toHaveLength(1);
    expect(checks.map((check) => check.rule)).not.toContain('account-delete-account');
  });

  it('refuses a wrong password or username and keeps everything', async () => {
    await signUp('finn');
    await signUp('mia');
    const browser = await signIn('finn');
    auth.mail.requests.length = 0;

    const wrongPassword = await deleteAs(browser, {
      confirmUsername: 'finn',
      password: 'not the password',
    });
    expect(wrongPassword.status).toBe(400);
    expect(await wrongPassword.text()).toContain('The password is not correct.');

    const otherName = await deleteAs(browser, { confirmUsername: 'mia', password });
    expect(otherName.status).toBe(400);
    expect(await otherName.text()).toContain('This is not your username.');

    expect(auth.users.rows.map((row) => row.username)).toEqual(['finn', 'mia']);
    expect(auth.mail.requests).toEqual([]);
    expect(await isSignedIn(browser)).toBe(true);
  });

  it('deletes only the own account, whatever username is typed', async () => {
    await signUp('finn');
    const miaId = await signUp('mia');
    const browser = await signIn('finn');
    // The password of finn with the name of mia: refused, and mia is untouched.
    const response = await deleteAs(browser, { confirmUsername: 'mia', password });
    expect(response.status).toBe(400);
    expect(auth.users.rows.some((row) => row.id === miaId)).toBe(true);
  });

  it('stops when the account used up its attempts', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    refuse = 'account-delete-account';
    const response = await deleteAs(browser, { confirmUsername: 'finn', password });
    expect(response.status).toBe(429);
    expect(auth.users.rows).toHaveLength(1);
  });

  it('refuses a form without a valid CSRF token and visitors who are not signed in', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    await browser.get('/account/delete');
    browser.token = '';
    expect(
      (await browser.post('/account/delete', { confirmUsername: 'finn', password })).status,
    ).toBe(403);
    expect(auth.users.rows).toHaveLength(1);

    const visitor = await new Browser(handle).get('/account/delete');
    expect(visitor.status).toBe(302);
    expect(visitor.headers.get('location')).toBe(
      `/login?redirectTo=${encodeURIComponent('/account/delete')}`,
    );
  });
});

describe('API keys', () => {
  async function createKey(browser: Browser, form: Record<string, string>) {
    await browser.get('/account/api-keys');
    return browser.post('/account/api-keys', { intent: 'create', ...form });
  }

  function tokenIn(html: string): string {
    return /value="(tb_[^"]+)"/.exec(html)?.[1] ?? '';
  }

  it('creates a key, shows it once and lists only its visible part', async () => {
    const finnId = await signUp('finn');
    const browser = await signIn('finn');
    auth.mail.requests.length = 0;
    browser.cookies.set(preferenceCookieNames.locale, 'de');

    const response = await createKey(browser, { name: 'Deploy', access: 'readWrite' });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const token = tokenIn(await response.text());
    expect(token).toMatch(/^tb_[2-9A-HJ-NP-Za-km-z]{8}_[2-9A-HJ-NP-Za-km-z]{32}$/);
    expect(auth.apiKeys.rows).toMatchObject([
      { userId: finnId, name: 'Deploy', scopes: ['read', 'write'], prefix: token.slice(0, 11) },
    ]);
    expect(auth.mail.requests).toEqual([{ kind: 'api_key_created', userId: finnId, locale: 'de' }]);
    expect(checks).toContainEqual({ rule: 'api-key-create-account', subject: finnId });

    const later = mainOf(await (await browser.get('/account/api-keys')).text());
    expect(later).toContain(token.slice(0, 11));
    expect(later).not.toContain(token.slice(12));
    const overview = mainOf(await (await browser.get('/account')).text());
    expect(overview).toContain('href="/account/api-keys"');
    expect(overview).toContain('1 aktiver API-Key.');
  });

  it('creates read-only keys unless write access is chosen', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    await createKey(browser, { name: 'Report' });
    expect(auth.apiKeys.rows[0]?.scopes).toEqual(['read']);
  });

  it('asks for a short name and stops at the limit of active keys', async () => {
    await signUp('finn');
    const browser = await signIn('finn');

    const empty = await createKey(browser, { name: '  ' });
    expect(empty.status).toBe(400);
    expect(await empty.text()).toContain('Enter a name.');
    const long = await createKey(browser, { name: 'x'.repeat(101) });
    expect(long.status).toBe(400);
    expect(await long.text()).toContain('Use at most 100 characters.');

    for (let index = 0; index < 10; index += 1) {
      expect((await createKey(browser, { name: `key ${String(index)}` })).status).toBe(200);
    }
    const eleventh = await createKey(browser, { name: 'one more' });
    expect(eleventh.status).toBe(400);
    expect(await eleventh.text()).toContain('You already have 10 active keys.');
    expect(auth.apiKeys.rows).toHaveLength(10);
  });

  it('needs a confirmed address', async () => {
    await signUp('finn');
    const userId = auth.users.rows[0]?.id ?? '';
    auth.users.update(userId, { emailVerifiedAt: null });
    const browser = await signIn('finn');
    const page = await browser.get('/account/api-keys');
    expect(await page.text()).toContain('Confirm your email address to create API keys.');
    const response = await browser.post('/account/api-keys', { intent: 'create', name: 'x' });
    expect(response.status).toBe(403);
    expect(auth.apiKeys.rows).toEqual([]);
  });

  it("revokes the own key and never someone else's", async () => {
    await signUp('finn');
    await signUp('mia');
    const finn = await signIn('finn');
    const mia = await signIn('mia');
    await createKey(finn, { name: 'Finn key' });
    await createKey(mia, { name: 'Mia key' });
    const finnKey = auth.apiKeys.rows.find((row) => row.name === 'Finn key');
    const miaKey = auth.apiKeys.rows.find((row) => row.name === 'Mia key');

    await finn.get('/account/api-keys');
    const foreign = await finn.post('/account/api-keys', {
      intent: 'revoke',
      key: miaKey?.id ?? '',
    });
    expect(foreign.headers.get('location')).toBe('/account/api-keys?done=missing');
    expect(auth.apiKeys.rows.find((row) => row.id === miaKey?.id)?.revokedAt).toBeNull();
    expect(mainOf(await (await finn.get('/account/api-keys')).text())).not.toContain('Mia key');

    const own = await finn.post('/account/api-keys', { intent: 'revoke', key: finnKey?.id ?? '' });
    expect(own.headers.get('location')).toBe('/account/api-keys?done=revoked');
    expect(auth.apiKeys.rows.find((row) => row.id === finnKey?.id)?.revokedAt).not.toBeNull();
    const after = await (await finn.get('/account/api-keys?done=revoked')).text();
    expect(after).toContain('The key is revoked.');
    expect(after).toContain('No active API keys.');

    const malformed = await finn.post('/account/api-keys', { intent: 'revoke', key: 'x' });
    expect(malformed.headers.get('location')).toBe('/account/api-keys?done=missing');
  });

  it('stops when the account created too many keys', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    refuse = 'api-key-create-account';
    expect((await createKey(browser, { name: 'x' })).status).toBe(429);
    expect(auth.apiKeys.rows).toEqual([]);
  });

  it('refuses forms without a valid CSRF token, unknown intents and visitors', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    await browser.get('/account/api-keys');
    expect((await browser.post('/account/api-keys', { intent: 'other' })).status).toBe(400);
    browser.token = '';
    expect((await browser.post('/account/api-keys', { intent: 'create', name: 'x' })).status).toBe(
      403,
    );
    expect(auth.apiKeys.rows).toEqual([]);

    const visitor = await new Browser(handle).get('/account/api-keys');
    expect(visitor.status).toBe(302);
  });

  it('are part of the export and go with the account', async () => {
    await signUp('finn');
    const browser = await signIn('finn');
    await createKey(browser, { name: 'Deploy' });
    const token = auth.apiKeys.rows[0]?.prefix ?? '';
    await browser.get('/account');
    const text = await (await browser.post('/account/export', {})).text();
    expect(text).toContain(`"prefix": "${token}"`);
    expect(text).not.toContain('keyHash');

    await browser.get('/account/delete');
    await browser.post('/account/delete', { confirmUsername: 'finn', password });
    expect(auth.apiKeys.rows).toEqual([]);
  });
});
