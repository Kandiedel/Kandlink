// The Playwright `test` for this app. Every test gets its own client address and fails on
// Content Security Policy violations and uncaught errors in the page.
import { randomBytes } from 'node:crypto';

import { createDatabase, setUserRole } from '@kandlink/db';
import { test as base, expect } from '@playwright/test';

import { e2eDatabaseUrlVariable } from './support/environment.ts';
import { mailsTo } from './support/mail.ts';

import type { Page } from '@playwright/test';

export { expect };

let addressCounter = 0;

/**
 * A unique address from the IPv6 documentation range, one /64 network per test, so rate
 * limits never carry over between tests, even if limits group addresses by network.
 */
function nextClientAddress(workerIndex: number): string {
  addressCounter += 1;
  return `2001:db8:${workerIndex.toString(16)}:${addressCounter.toString(16)}::1`;
}

export interface NewAccount {
  readonly email: string;
  readonly username: string;
  readonly password: string;
}

interface Fixtures {
  /** Fresh credentials that no other test uses. Nothing is created yet. */
  readonly account: NewAccount;
  /** Collects CSP violations and page errors and fails the test when there are any. */
  readonly pageProblems: string[];
}

export const test = base.extend<Fixtures>({
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use, testInfo) => {
    await use({
      ...extraHTTPHeaders,
      'x-forwarded-for': nextClientAddress(testInfo.workerIndex),
    });
  },

  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructuring pattern for fixture arguments, even when none are used
  account: async ({}, use) => {
    const id = randomBytes(6).toString('hex');
    await use({
      email: `e2e-${id}@example.com`,
      username: `e2e_${id}`,
      password: `correct horse battery ${id}`,
    });
  },

  pageProblems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error' && message.text().includes('Content Security Policy')) {
          problems.push(`CSP: ${message.text()}`);
        }
      });
      page.on('pageerror', (error) => {
        problems.push(`Page error: ${error.message}`);
      });
      await use(problems);
      expect(problems, 'CSP violations and page errors').toEqual([]);
    },
    { auto: true },
  ],
});

export async function signUp(page: Page, account: NewAccount): Promise<void> {
  await page.goto('/signup');
  await page.getByLabel('Email address', { exact: true }).fill(account.email);
  await page.getByLabel('Username', { exact: true }).fill(account.username);
  await page.getByLabel('Password', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Check your inbox' })).toBeVisible();
}

export async function signIn(page: Page, identifier: string, password: string): Promise<void> {
  await page.getByLabel('Email address or username').fill(identifier);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** Signs up, confirms the address with the link from the mail and signs in. */
export async function signInConfirmed(page: Page, account: NewAccount): Promise<void> {
  await signUp(page, account);
  await expect.poll(async () => (await mailsTo(account.email)).length).toBe(1);
  const [mail] = await mailsTo(account.email);
  await page.goto(/href="([^"]+)"/.exec(mail?.html ?? '')?.[1] ?? '');
  await page.getByRole('button', { name: 'Confirm email address' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Email address confirmed' }),
  ).toBeVisible();
  await page.goto('/login');
  await signIn(page, account.username, account.password);
  await expect(page.getByRole('heading', { level: 1, name: 'Links' })).toBeVisible();
}

/**
 * Makes the account an admin, like `pnpm admin:grant` does: the role is only ever given on
 * the server, never through the app.
 */
export async function grantAdmin(username: string): Promise<void> {
  const url = process.env[e2eDatabaseUrlVariable];
  if (url === undefined) {
    throw new Error(`${e2eDatabaseUrlVariable} is not set; run the tests with \`pnpm test:e2e\``);
  }
  const connection = createDatabase({ url, applicationName: 'e2e', maxConnections: 1 });
  try {
    expect(await setUserRole(connection.db, username, 'admin')).not.toBe('notFound');
  } finally {
    await connection.close();
  }
}
