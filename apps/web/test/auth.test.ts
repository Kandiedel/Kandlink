// Sign-up, sign-in and sign-out through the real server build, with the real account and
// session services on in-memory storage.
import {
  createEmailVerificationMail,
  createPasswordResetMail,
  verifyPassword,
} from '@kandlink/core';
import { fastArgon2 } from '@kandlink/core/testing';
import { preferenceCookieNames } from '@kandlink/i18n';
import { createRequestHandler, RouterContextProvider } from 'react-router';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { appContextsOf } from '../server/build.ts';

import { createTestAuth } from './support/auth.ts';
import { startTestApp, testAppOrigin as appOrigin } from './support/test-app.ts';

import type { AuthServices } from '../app/lib/session.server.ts';
import type { TestAuth } from './support/auth.ts';
import type { TestApp } from './support/test-app.ts';
import type { BreachedPasswordCheck } from '@kandlink/core';

let app: TestApp;
let auth: TestAuth;
/** What the next request hands to the app; `null` simulates a server without a database. */
let services: AuthServices | null;
let handle: (request: Request) => Promise<Response>;
let breached: Set<string>;

const breachedPasswords: BreachedPasswordCheck = {
  isBreached: (password) => Promise.resolve(breached.has(password)),
};

beforeAll(async () => {
  app = await startTestApp();
  const handler = createRequestHandler(app.loadBuild, 'development');
  const contexts = appContextsOf(await app.loadBuild());
  handle = (request) => {
    const context = new RouterContextProvider();
    context.set(contexts.authServices, services);
    return handler(request, context);
  };
});

beforeEach(() => {
  breached = new Set();
  auth = createTestAuth(breachedPasswords);
  services = auth.services;
});

afterAll(async () => {
  await app.close();
});

const password = 'correct horse battery';

/** A minimal browser: keeps cookies and the CSRF token of the last page it rendered. */
class Browser {
  readonly cookies = new Map<string, string>();
  token = '';

  async get(path: string): Promise<Response> {
    const response = await this.#send(new Request(new URL(path, appOrigin), this.#init()));
    const html = await response.clone().text();
    this.token = /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? this.token;
    return response;
  }

  /** Submits a form from the app: same origin, with the cookies and the current token. */
  post(path: string, form: Record<string, string>): Promise<Response> {
    const init = this.#init();
    return this.#send(
      new Request(new URL(path, appOrigin), {
        method: 'POST',
        headers: { ...init.headers, origin: appOrigin, 'sec-fetch-site': 'same-origin' },
        body: new URLSearchParams({ csrf: this.token, ...form }),
      }),
    );
  }

  async #send(request: Request): Promise<Response> {
    const response = await handle(request);
    for (const cookie of response.headers.getSetCookie()) {
      const [pair = '', ...attributes] = cookie.split('; ');
      const [name = '', value = ''] = pair.split('=');
      const expired = attributes.includes('Max-Age=0');
      if (expired || value === '') {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
    return response;
  }

  #init(): { headers: Record<string, string> } {
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    return { headers: cookie === '' ? {} : { cookie } };
  }
}

async function signUp(
  browser: Browser,
  form: { email: string; username: string; password: string },
): Promise<Response> {
  await browser.get('/signup');
  return browser.post('/signup', form);
}

async function signIn(browser: Browser, identifier: string, secret = password) {
  await browser.get('/login');
  return browser.post('/login', { identifier, password: secret });
}

async function signedInBrowser(): Promise<Browser> {
  await signUp(new Browser(), { email: 'finn@example.com', username: 'finn', password });
  const browser = new Browser();
  await signIn(browser, 'finn');
  await browser.get('/');
  return browser;
}

describe('form checks', () => {
  it.each(['/signup', '/login', '/forgot-password'])(
    'leaves them to the server on %s, so the browser shows none of its own messages',
    async (path) => {
      const html = await (await new Browser().get(path)).text();
      expect(html).toMatch(/<form[^>]*\snovalidate=""/i);
    },
  );
});

describe('sign-up', () => {
  it('creates the account and shows the confirmation page', async () => {
    const response = await signUp(new Browser(), {
      email: ' Finn@Example.com ',
      username: 'Finn',
      password,
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/signup/done');
    expect(auth.users.rows).toMatchObject([{ email: 'Finn@Example.com', username: 'finn' }]);
    expect(auth.mail.requests.map((request) => request.kind)).toEqual(['email_verification']);
    // No automatic sign-in.
    expect(response.headers.get('set-cookie')).toBeNull();

    const done = await (await new Browser().get('/signup/done')).text();
    expect(done).toContain('>Check your inbox</h1>');
  });

  it('answers a taken email address exactly like a new one', async () => {
    await signUp(new Browser(), { email: 'finn@example.com', username: 'finn', password });
    const response = await signUp(new Browser(), {
      email: 'FINN@example.com',
      username: 'someone',
      password,
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/signup/done');
    expect(auth.users.rows).toHaveLength(1);
    // Only the owner of the address learns about it, by mail.
    expect(auth.mail.requests.slice(1)).toEqual([
      { kind: 'account_exists', userId: auth.users.rows[0]?.id, locale: 'en' },
    ]);
  });

  it('writes the notice for a taken address in the language of the form', async () => {
    await signUp(new Browser(), { email: 'finn@example.com', username: 'finn', password });
    const browser = new Browser();
    browser.cookies.set(preferenceCookieNames.locale, 'de');
    await signUp(browser, { email: 'finn@example.com', username: 'someone', password });
    expect(auth.mail.requests.slice(1)).toMatchObject([{ kind: 'account_exists', locale: 'de' }]);
  });

  it('reports invalid fields next to them and keeps the entries', async () => {
    const response = await signUp(new Browser(), {
      email: 'not-an-address',
      username: 'a',
      password: 'short',
    });
    expect(response.status).toBe(400);
    const html = await response.text();
    expect(html).toContain('Enter a valid email address, for example name@example.com.');
    expect(html).toContain('Use 3 to 30 lowercase letters, digits, hyphens or underscores.');
    expect(html).toContain('Use at least 12 characters.');
    expect(html.match(/aria-invalid="true"/g)).toHaveLength(3);
    expect(html).toContain('value="not-an-address"');
    // The password is never sent back.
    expect(html).not.toContain('value="short"');
    expect(auth.users.rows).toEqual([]);
  });

  it('reports a taken or reserved username openly', async () => {
    await signUp(new Browser(), { email: 'finn@example.com', username: 'finn', password });
    const taken = await signUp(new Browser(), {
      email: 'other@example.com',
      username: 'finn',
      password,
    });
    expect(await taken.text()).toContain('This username is already taken.');
    const reserved = await signUp(new Browser(), {
      email: 'other@example.com',
      username: 'testbrand',
      password,
    });
    expect(await reserved.text()).toContain('This username is reserved.');
  });

  it('refuses breached passwords, in the chosen language', async () => {
    breached.add(password);
    const browser = new Browser();
    browser.cookies.set('lang', 'de');
    const response = await signUp(browser, {
      email: 'finn@example.com',
      username: 'finn',
      password,
    });
    expect(response.status).toBe(400);
    const html = await response.text();
    expect(html).toContain('Dieses Passwort taucht in einem bekannten Datenleck auf');
    expect(html).toContain('<title>Konto erstellen · Testbrand</title>');
  });
});

describe('sign-in', () => {
  beforeEach(async () => {
    await signUp(new Browser(), { email: 'finn@example.com', username: 'finn', password });
  });

  it.each(['finn', 'FINN', 'finn@example.com', 'Finn@Example.COM'])(
    'signs in with %j and sets a host-only, script-proof session cookie',
    async (identifier) => {
      const browser = new Browser();
      const response = await signIn(browser, identifier);
      expect(response.status).toBe(303);
      expect(response.headers.get('location')).toBe('/');
      expect(response.headers.getSetCookie()).toEqual([
        expect.stringMatching(
          /^session=[\w-]{43}; Path=\/; Expires=[^;]+ GMT; HttpOnly; SameSite=Lax$/,
        ),
      ]);
      expect(auth.sessions.rows.size).toBe(1);
    },
  );

  it('asks for empty fields next to them, without checking any account', async () => {
    const browser = new Browser();
    browser.cookies.set('lang', 'de');
    const response = await signIn(browser, '  ', '');
    expect(response.status).toBe(400);
    const html = await response.text();
    expect(html).toContain('Gib deine E-Mail-Adresse oder deinen Benutzernamen ein.');
    expect(html).toContain('Gib dein Passwort ein.');
    expect(html.match(/aria-invalid="true"/g)).toHaveLength(2);
    expect(html).not.toContain('role="alert"');
  });

  it('gives one generic answer for an unknown account and a wrong password', async () => {
    const unknown = await signIn(new Browser(), 'nobody', password);
    const wrong = await signIn(new Browser(), 'finn', 'not the password at all');
    for (const response of [unknown, wrong]) {
      expect(response.status).toBe(400);
      expect(response.headers.get('set-cookie')).toBeNull();
      const html = await response.text();
      expect(html).toMatch(/<p role="alert"[^>]*>The email address/);
      expect(html).toContain('The email address, username or password is not correct.');
    }
    expect(auth.sessions.rows.size).toBe(0);
  });

  it('returns to the page that asked for the sign-in, but never off-site', async () => {
    const browser = new Browser();
    const login = await browser.get('/');
    expect(login.status).toBe(302);
    expect(login.headers.get('location')).toBe('/login');

    const kept = await browser.get('/login?redirectTo=%2Flinks%3Fpage%3D2');
    expect(await kept.text()).toContain('name="redirectTo" value="/links?page=2"');
    const response = await browser.post('/login', {
      identifier: 'finn',
      password,
      redirectTo: '//evil.example/',
    });
    expect(response.headers.get('location')).toBe('/');
  });

  it('replaces an existing session instead of reusing it', async () => {
    const browser = new Browser();
    await signIn(browser, 'finn');
    const first = browser.cookies.get('session');
    await browser.get('/');
    await browser.post('/login', { identifier: 'finn', password });
    const second = browser.cookies.get('session');
    expect(second).toBeDefined();
    expect(second).not.toBe(first);
    expect(auth.sessions.rows.size).toBe(1);
  });

  it('answers 503 without the account services', async () => {
    const browser = new Browser();
    await browser.get('/login');
    services = null;
    const response = await browser.post('/login', { identifier: 'finn', password });
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('>Temporarily unavailable</h1>');
  });
});

describe('signed-in pages', () => {
  it('shows the start page with the username, never from a shared cache', async () => {
    const browser = await signedInBrowser();
    const response = await browser.get('/');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const html = await response.text();
    expect(html).toMatch(/Signed in as(<!-- -->)? <span[^>]*>finn<\/span>/);
    expect(html).toContain('<title>Links · Testbrand</title>');
  });

  it.each(['/login', '/signup', '/signup/done', '/forgot-password', '/forgot-password/sent'])(
    'sends signed-in users from %s home',
    async (path) => {
      const browser = await signedInBrowser();
      const response = await browser.get(path);
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe('/');
    },
  );

  it('sends visitors without a session to the sign-in page and keeps the target', async () => {
    const response = await new Browser().get('/?tab=all');
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/login?redirectTo=%2F%3Ftab%3Dall');
  });

  it('removes an unknown session cookie', async () => {
    const browser = new Browser();
    browser.cookies.set('session', 'a'.repeat(43));
    const response = await browser.get('/login');
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toContain(
      'session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax',
    );
  });

  it('binds form tokens to the session: a token from before the sign-in no longer works', async () => {
    await signUp(new Browser(), { email: 'finn@example.com', username: 'finn', password });
    const browser = new Browser();
    await browser.get('/login');
    const anonymousToken = browser.token;
    await browser.post('/login', { identifier: 'finn', password });
    const stale = await browser.post('/preferences', { theme: 'dark', csrf: anonymousToken });
    expect(stale.status).toBe(403);
    await browser.get('/');
    expect(browser.token).not.toBe(anonymousToken);
    const fresh = await browser.post('/preferences', { theme: 'dark', returnTo: '/' });
    expect(fresh.status).toBe(303);
  });
});

describe('sign-out', () => {
  it('deletes the session and the cookie', async () => {
    const browser = await signedInBrowser();
    expect(auth.sessions.rows.size).toBe(1);
    const response = await browser.post('/logout', {});
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/login');
    expect(response.headers.getSetCookie()).toContain(
      'session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax',
    );
    expect(auth.sessions.rows.size).toBe(0);
    expect((await browser.get('/')).headers.get('location')).toBe('/login');
  });

  it('only signs out with a form submission', async () => {
    const browser = await signedInBrowser();
    const response = await browser.get('/logout');
    expect(response.status).toBe(302);
    expect(auth.sessions.rows.size).toBe(1);
    const forged = await handle(
      new Request(new URL('/logout', appOrigin), {
        method: 'POST',
        headers: { cookie: `session=${browser.cookies.get('session') ?? ''}` },
      }),
    );
    expect(forged.status).toBe(403);
    expect(auth.sessions.rows.size).toBe(1);
  });
});

describe('email verification', () => {
  /** Issues a link like the mail worker does and returns its token. */
  async function issueLink(mailId = 'mail-1'): Promise<string> {
    const prepare = createEmailVerificationMail({
      tokens: auth.tokens,
      verifyUrl: (token) => `${appOrigin}/verify-email?token=${token}`,
    });
    const user = auth.users.byId(auth.users.rows[0]?.id ?? '');
    if (user === undefined) {
      throw new Error('no account');
    }
    const content = await prepare(user, mailId);
    return new URL(content?.verifyUrl ?? appOrigin).searchParams.get('token') ?? '';
  }

  it('queues the link at sign-up, in the language of the form', async () => {
    const browser = new Browser();
    browser.cookies.set(preferenceCookieNames.locale, 'de');
    await signUp(browser, { email: 'finn@example.com', username: 'finn', password });
    expect(auth.mail.requests).toEqual([
      { kind: 'email_verification', userId: auth.users.rows[0]?.id, locale: 'de' },
    ]);
  });

  it('only shows a button when the link is opened, so scanners cannot use it up', async () => {
    await signUp(new Browser(), { email: 'finn@example.com', username: 'finn', password });
    const token = await issueLink();
    const browser = new Browser();
    const page = await (await browser.get(`/verify-email?token=${token}`)).text();
    expect(page).toContain('>Confirm your email address</h1>');
    expect(page).toContain(`name="token" value="${token}"`);
    expect(page).toMatch(/<form[^>]*action="\/verify-email"/);
    expect(auth.users.rows[0]?.emailVerifiedAt).toBeNull();

    const confirmed = await browser.post('/verify-email', { token });
    expect(confirmed.status).toBe(200);
    expect(await confirmed.text()).toContain('>Email address confirmed</h1>');
    expect(auth.users.rows[0]?.emailVerifiedAt).toBeInstanceOf(Date);

    const again = await browser.post('/verify-email', { token });
    expect(again.status).toBe(400);
    expect(await again.text()).toContain('>This link no longer works</h1>');
  });

  it('says at once when a link is malformed', async () => {
    const page = await (await new Browser().get('/verify-email?token=nope')).text();
    expect(page).toContain('>This link no longer works</h1>');
    expect(page).not.toContain('name="token"');
  });

  it('says at once when a link is used, replaced or unknown, without a button', async () => {
    await signUp(new Browser(), { email: 'finn@example.com', username: 'finn', password });
    const replaced = await issueLink('mail-1');
    const token = await issueLink('mail-2');
    const browser = new Browser();
    await browser.get(`/verify-email?token=${token}`);
    await browser.post('/verify-email', { token });
    const unknown = 'A'.repeat(43);

    for (const link of [token, replaced, unknown]) {
      const page = await (await browser.get(`/verify-email?token=${link}`)).text();
      expect(page).toContain('>This link no longer works</h1>');
      expect(page).not.toContain('name="token"');
      // The page reads the same whatever the reason.
      expect(page).not.toMatch(/expired|replaced|already/i);
    }
  });

  it('asks signed-in users to confirm and sends a new link on request', async () => {
    const browser = await signedInBrowser();
    const home = await (await browser.get('/')).text();
    expect(home).toContain('>Confirm your email address</h2>');
    expect(home).toContain('finn@example.com');
    auth.mail.requests.length = 0;

    browser.cookies.set(preferenceCookieNames.locale, 'de');
    const response = await browser.post('/verify-email/resend', {});
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/?verification=sent');
    expect(auth.mail.requests).toEqual([
      { kind: 'email_verification', userId: auth.users.rows[0]?.id, locale: 'de' },
    ]);
    const sent = await (await browser.get('/?verification=sent')).text();
    expect(sent).toContain('Ein neuer Link ist unterwegs.');
  });

  it('hides the request once the address is confirmed', async () => {
    const browser = await signedInBrowser();
    const token = await issueLink();
    await browser.get(`/verify-email?token=${token}`);
    const confirmed = await (await browser.post('/verify-email', { token })).text();
    expect(confirmed).toContain('href="/"');
    const home = await (await browser.get('/')).text();
    expect(home).not.toContain('Confirm your email address');

    auth.mail.requests.length = 0;
    await browser.post('/verify-email/resend', {});
    expect(auth.mail.requests).toEqual([]);
  });

  it('accepts link requests only from signed-in users', async () => {
    const browser = new Browser();
    await browser.get('/login');
    const response = await browser.post('/verify-email/resend', {});
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toMatch(/^\/login/);
    expect(auth.mail.requests).toEqual([]);
  });
});

describe('password reset', () => {
  const newPassword = 'a brand new passphrase';

  async function createAccount() {
    await signUp(new Browser(), { email: 'finn@example.com', username: 'finn', password });
    auth.mail.requests.length = 0;
  }

  /** Issues a link like the mail worker does and returns its token. */
  async function issueLink(mailId = 'mail-1'): Promise<string> {
    const prepare = createPasswordResetMail({
      tokens: auth.tokens,
      resetUrl: (token) => `${appOrigin}/reset-password?token=${token}`,
    });
    const user = auth.users.byId(auth.users.rows[0]?.id ?? '');
    if (user === undefined) {
      throw new Error('no account');
    }
    const content = await prepare(user, mailId);
    return new URL(content.resetUrl).searchParams.get('token') ?? '';
  }

  async function passwordWorks(secret: string): Promise<boolean> {
    const hash = auth.users.rows[0]?.passwordHash ?? '';
    return (await verifyPassword(hash, secret, fastArgon2)).valid;
  }

  it('is linked from the sign-in page', async () => {
    const html = await (await new Browser().get('/login')).text();
    expect(html).toMatch(/<a[^>]*href="\/forgot-password"[^>]*>Forgot your password\?<\/a>/);
  });

  it('answers known and unknown addresses alike, and sends a link only to an account', async () => {
    await createAccount();
    const browser = new Browser();
    browser.cookies.set(preferenceCookieNames.locale, 'de');
    for (const email of [' FINN@example.com ', 'nobody@example.com']) {
      await browser.get('/forgot-password');
      const response = await browser.post('/forgot-password', { email });
      expect(response.status).toBe(303);
      expect(response.headers.get('location')).toBe('/forgot-password/sent');
    }
    expect(auth.mail.requests).toEqual([
      { kind: 'password_reset', userId: auth.users.rows[0]?.id, locale: 'de' },
    ]);
    const sent = await (await browser.get('/forgot-password/sent')).text();
    expect(sent).toContain('>Schau in dein Postfach</h1>');
    expect(sent).toContain('30 Minuten');
  });

  it('reports a missing or malformed address next to the field', async () => {
    const browser = new Browser();
    await browser.get('/forgot-password');
    const empty = await browser.post('/forgot-password', { email: ' ' });
    expect(empty.status).toBe(400);
    expect(await empty.text()).toContain('Enter your email address.');
    const malformed = await browser.post('/forgot-password', { email: 'finn@' });
    expect(malformed.status).toBe(400);
    const html = await malformed.text();
    expect(html).toContain('Enter a valid email address');
    expect(html).toContain('value="finn@"');
    expect(auth.mail.requests).toEqual([]);
  });

  it('sets the new password, signs nobody in and tells the owner', async () => {
    await createAccount();
    const token = await issueLink();
    const browser = new Browser();
    const page = await (await browser.get(`/reset-password?token=${token}`)).text();
    expect(page).toContain('>Choose a new password</h1>');
    expect(page).toContain(`name="token" value="${token}"`);
    expect(page).toMatch(/<form[^>]*action="\/reset-password"/);
    expect(page).toMatch(/autocomplete="new-password"/i);

    browser.cookies.set(preferenceCookieNames.locale, 'de');
    const response = await browser.post('/reset-password', { token, password: newPassword });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/login?reset=done');
    expect(await passwordWorks(newPassword)).toBe(true);
    expect(await passwordWorks(password)).toBe(false);
    expect(auth.users.rows[0]?.emailVerifiedAt).toBeInstanceOf(Date);
    expect(auth.mail.requests).toEqual([
      { kind: 'password_changed', userId: auth.users.rows[0]?.id, locale: 'de' },
    ]);
    expect(browser.cookies.has('session')).toBe(false);

    const login = await (await browser.get('/login?reset=done')).text();
    expect(login).toMatch(/<p role="status"[^>]*>Dein Passwort wurde geändert/);
    expect((await signIn(browser, 'finn', password)).status).toBe(400);
    expect((await signIn(browser, 'finn', newPassword)).status).toBe(303);
  });

  it('ends every session of the account, the own one included', async () => {
    const browser = await signedInBrowser();
    const other = new Browser();
    await signIn(other, 'finn');
    const token = await issueLink();

    await browser.get(`/reset-password?token=${token}`);
    const response = await browser.post('/reset-password', { token, password: newPassword });
    expect(response.headers.getSetCookie()).toContain(
      'session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax',
    );
    expect(auth.sessions.rows.size).toBe(0);
    for (const visitor of [browser, other]) {
      const home = await visitor.get('/');
      expect(home.status).toBe(302);
      expect(home.headers.get('location')).toBe('/login');
    }
  });

  it('refuses a weak password, keeps the link and works without JavaScript', async () => {
    await createAccount();
    breached.add(newPassword);
    const token = await issueLink();
    const browser = new Browser();
    await browser.get(`/reset-password?token=${token}`);

    for (const [secret, message] of [
      ['short', 'Use at least 12 characters.'],
      [newPassword, 'This password appears in a known data breach'],
    ] as const) {
      const response = await browser.post('/reset-password', { token, password: secret });
      expect(response.status).toBe(400);
      const html = await response.text();
      expect(html).toContain(message);
      // The page of the answer carries the token, so the visitor can try again.
      expect(html).toContain(`name="token" value="${token}"`);
    }
    expect(await passwordWorks(password)).toBe(true);
    expect(auth.mail.requests).toEqual([]);

    const retried = await browser.post('/reset-password', { token, password: `${newPassword}!` });
    expect(retried.status).toBe(303);
  });

  it('says at once when a link is used, replaced, unknown or malformed, without a form', async () => {
    await createAccount();
    const replaced = await issueLink('mail-1');
    const token = await issueLink('mail-2');
    const browser = new Browser();
    await browser.get(`/reset-password?token=${token}`);
    await browser.post('/reset-password', { token, password: newPassword });

    for (const link of [token, replaced, 'A'.repeat(43), 'nope']) {
      const page = await (await browser.get(`/reset-password?token=${link}`)).text();
      expect(page).toContain('>This link no longer works</h1>');
      expect(page).toContain('href="/forgot-password"');
      expect(page).not.toContain('name="password"');
      // The page reads the same whatever the reason.
      expect(page).not.toMatch(/expired|replaced|already/i);
    }

    const again = await browser.post('/reset-password', { token, password: `${newPassword}!` });
    expect(again.status).toBe(400);
    expect(await again.text()).toContain('>This link no longer works</h1>');
    expect(await passwordWorks(newPassword)).toBe(true);
  });
});
