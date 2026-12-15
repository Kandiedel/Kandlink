// Reporting abuse: the public form and the list of reports for admins, through the real
// server build with the real services on in-memory storage.
import { createRequestHandler, RouterContextProvider } from 'react-router';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { appContextsOf } from '../server/build.ts';

import { createTestAuth } from './support/auth.ts';
import { Browser } from './support/browser.ts';
import { startTestApp } from './support/test-app.ts';

import type { TestAuth } from './support/auth.ts';
import type { TestApp } from './support/test-app.ts';
import type { Link } from '@kandlink/core';
import type { RateLimitDecision, RateLimiter } from '@kandlink/rate-limit';

let app: TestApp;
let auth: TestAuth;
let handle: (request: Request) => Promise<Response>;
/** Rule names the limiter was asked about, with their subjects. */
let checks: { readonly rule: string; readonly subject: string }[];
/** Rules that refuse every request. */
let refusing: Set<string>;

const limiter: RateLimiter = {
  check: (rule, subject) => {
    checks.push({ rule: rule.name, subject });
    const decision: RateLimitDecision = refusing.has(rule.name)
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
  refusing = new Set();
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

async function ownLink(username: string, alias = 'free-prize'): Promise<Link> {
  const user = await auth.users.findByUsername(username);
  if (user === null) {
    throw new Error('no user');
  }
  return auth.services.links.create(user, { targetUrl: 'https://phish.example/login', alias });
}

function mainOf(html: string): string {
  return /<main[\s\S]*<\/main>/.exec(html)?.[0] ?? '';
}

/** A visitor without an account on the form, ready to send it. */
async function visitor(path = '/report'): Promise<{ browser: Browser; page: string }> {
  const browser = new Browser(handle);
  const response = await browser.get(path);
  expect(response.status).toBe(200);
  return { browser, page: mainOf(await response.text()) };
}

const report = {
  link: 'http://short.localhost:5176/free-prize',
  category: 'phishing',
  description: 'Asks for my bank login.',
  website: '',
};

describe('report form', () => {
  it('needs no account and fills in a short link from the error page', async () => {
    const { page } = await visitor('/report?code=free-prize');
    expect(page).toContain('Report abuse');
    expect(page).toContain('value="short.localhost:5176/free-prize"');
    // The hidden field is out of reach for people, screen readers and the keyboard.
    expect(page).toMatch(/<div class="visually-hidden" aria-hidden="true">/);
    expect(page).toMatch(/<input id="report-website"[^>]* tabindex="-1"[^>]* name="website"/);

    // Only something that can be a code goes back into the page.
    const odd = await visitor('/report?code=%3Cscript%3E');
    expect(odd.page).toMatch(/<input[^>]* name="link" value=""/);
    expect(odd.page).not.toContain('&lt;script');
  });

  it('stores a report about an existing link, tells the operators and says thanks', async () => {
    await signUp('finn');
    const link = await ownLink('finn');
    const { browser } = await visitor();
    checks = [];
    const response = await browser.post('/report', report);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/report?sent');
    expect(auth.reports.rows).toMatchObject([
      {
        linkId: link.id,
        code: 'free-prize',
        category: 'phishing',
        description: 'Asks for my bank login.',
        status: 'open',
      },
    ]);
    expect(auth.mail.requests.at(-1)).toEqual({
      kind: 'abuse_report',
      userId: null,
      locale: 'en',
      abuseReportId: auth.reports.rows[0]?.id,
    });
    expect(checks.map((check) => check.rule)).toEqual([
      'web-mutation',
      'abuse-report-ip',
      'abuse-report-ip-link',
      'abuse-report-link',
    ]);
    expect(checks.at(-1)?.subject).toBe('free-prize');

    const thanks = mainOf(await (await browser.get('/report?sent')).text());
    expect(thanks).toContain('We received your report');
    expect(thanks).toContain('href="/report"');
  });

  it('shows what is wrong with the input, without using up the limit', async () => {
    const { browser } = await visitor();
    const response = await browser.post('/report', {
      link: '',
      category: 'scam',
      description: 'x'.repeat(1001),
      website: '',
    });
    expect(response.status).toBe(400);
    const page = mainOf(await response.text());
    expect(page).toContain('Enter the short link.');
    expect(page).toContain('Choose a category.');
    expect(page).toContain('Use at most 1,000 characters.');
    expect(checks.map((check) => check.rule)).toEqual(['web-mutation']);

    const invalid = await browser.post('/report', { ...report, link: 'https://evil.example/a b' });
    expect(invalid.status).toBe(400);
    expect(mainOf(await invalid.text())).toContain('This is not a short link.');
    expect(auth.reports.rows).toEqual([]);
  });

  it('thanks for a code without a link like for any other, and stores nothing', async () => {
    const { browser } = await visitor();
    const response = await browser.post('/report', { ...report, link: 'Abc2345' });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/report?sent');
    expect(auth.reports.rows).toEqual([]);
    expect(auth.mail.requests).toEqual([]);
  });

  it('thanks a bot that filled in the hidden field, and stores nothing', async () => {
    await signUp('finn');
    await ownLink('finn');
    const { browser } = await visitor();
    const response = await browser.post('/report', { ...report, website: 'https://spam.example' });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/report?sent');
    expect(auth.reports.rows).toEqual([]);
  });

  it('refuses a client over its limit with the 429 page', async () => {
    await signUp('finn');
    await ownLink('finn');
    refusing.add('abuse-report-ip');
    const { browser } = await visitor();
    const response = await browser.post('/report', report);
    expect(response.status).toBe(429);
    expect(auth.reports.rows).toEqual([]);
  });

  it('thanks for repeats of a link but stores them no more', async () => {
    await signUp('finn');
    await ownLink('finn');
    const { browser } = await visitor();
    refusing.add('abuse-report-ip-link');
    const repeat = await browser.post('/report', report);
    expect(repeat.status).toBe(303);
    expect(auth.reports.rows).toEqual([]);
    // A repeat does not count against the budget of the link.
    expect(checks.map((check) => check.rule)).not.toContain('abuse-report-link');

    refusing = new Set(['abuse-report-link']);
    const flood = await browser.post('/report', report);
    expect(flood.status).toBe(303);
    expect(auth.reports.rows).toEqual([]);
  });
});

describe('reports for admins', () => {
  it('look like a page that does not exist to everyone but admins', async () => {
    await signUp('finn');
    const finn = await signIn('finn');
    await finn.get('/account');
    expect((await finn.get('/admin/reports')).status).toBe(404);
    expect((await finn.post('/admin/reports', { intent: 'resolve', reportId: 'x' })).status).toBe(
      404,
    );
    expect((await new Browser(handle).get('/admin/reports')).status).toBe(302);
  });

  it('lists open reports with what was written, and marks one as done', async () => {
    await signUp('finn');
    await signUp('ada', 'admin');
    await ownLink('finn');
    const { browser } = await visitor();
    await browser.post('/report', { ...report, description: 'Line one\n<b>Line two</b>' });
    const ada = await signIn('ada');
    expect(await (await ada.get('/account')).text()).toContain('href="/admin/reports"');

    const open = mainOf(await (await ada.get('/admin/reports')).text());
    expect(open).toContain('short.localhost:5176/free-prize');
    expect(open).toContain('Phishing');
    expect(open).toContain('Line one\n&lt;b&gt;Line two&lt;/b&gt;');
    expect(open).toContain('Not blocked');
    expect(open).toContain('href="/admin?code=free-prize"');

    const id = auth.reports.rows[0]?.id ?? '';
    const resolved = await ada.post('/admin/reports', { intent: 'resolve', reportId: id });
    expect(resolved.status).toBe(303);
    expect(resolved.headers.get('location')).toBe('/admin/reports?done=resolved');
    const after = mainOf(await (await ada.get('/admin/reports?done=resolved')).text());
    expect(after).toContain('The report is marked as done.');
    expect(after).toContain('No open reports.');
    const done = mainOf(await (await ada.get('/admin/reports?status=resolved')).text());
    expect(done).toContain('Done by ada');
    expect(done).not.toContain('Mark as done');

    expect((await ada.post('/admin/reports', { intent: 'resolve', reportId: 'x' })).status).toBe(
      404,
    );
  });

  it('marks the open reports of a link as done when an admin blocks it', async () => {
    await signUp('finn');
    await signUp('ada', 'admin');
    const link = await ownLink('finn');
    const { browser } = await visitor();
    await browser.post('/report', report);
    const ada = await signIn('ada');
    await ada.get('/admin?code=free-prize');
    await ada.post('/admin?code=free-prize', {
      intent: 'block',
      linkId: link.id,
      code: link.code,
      reason: 'phishing',
      note: '',
    });
    expect(mainOf(await (await ada.get('/admin/reports')).text())).toContain('No open reports.');
    const done = mainOf(await (await ada.get('/admin/reports?status=resolved')).text());
    expect(done).toContain('Blocked');
    expect(done).toContain('Done by ada');
  });
});
