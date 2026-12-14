// The account pages: changing the password and signing out other devices, through the real
// server build with the real account and session services on in-memory storage.
import { verifyPassword } from '@kandlink/core';
import { preferenceCookieNames } from '@kandlink/i18n';
import { createRequestHandler, RouterContextProvider } from 'react-router';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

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
