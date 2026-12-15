import { text as streamText } from 'node:stream/consumers';

import { expect, signIn, signUp, test } from './fixtures.ts';
import { z } from 'zod';

import { appOrigin, brandName } from './support/environment.ts';
import { mailsTo } from './support/mail.ts';

import type { NewAccount } from './fixtures.ts';
import type { Browser, Download, Page } from '@playwright/test';

async function changeNoticesTo(address: string) {
  const mails = await mailsTo(address);
  return mails.filter((mail) => mail.subject === `Your ${brandName} password was changed`);
}

/** Signs up and in on a fresh page and opens the account overview. */
async function signedIn(page: Page, account: NewAccount): Promise<void> {
  await signUp(page, account);
  await page.goto('/login');
  await signIn(page, account.username, account.password);
  await expect(page.getByRole('heading', { level: 1, name: 'Links' })).toBeVisible();
  await page.goto('/account');
  await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();
}

/** A second device: its own browser context, signed in to the same account. */
async function otherDevice(
  browser: Browser,
  account: NewAccount,
  extraHTTPHeaders: Record<string, string> | undefined,
): Promise<Page> {
  const context = await browser.newContext({
    baseURL: appOrigin,
    extraHTTPHeaders: extraHTTPHeaders ?? {},
  });
  const page = await context.newPage();
  await page.goto('/login');
  await signIn(page, account.username, account.password);
  await expect(page.getByRole('heading', { level: 1, name: 'Links' })).toBeVisible();
  return page;
}

test.describe('account', () => {
  test('changes the password and signs out the other device', async ({
    page,
    account,
    browser,
    extraHTTPHeaders,
  }) => {
    const newPassword = `${account.password} renewed`;
    await signedIn(page, account);
    const other = await otherDevice(browser, account, extraHTTPHeaders);

    await page.getByRole('link', { name: 'Change password' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Change password' })).toBeVisible();
    await page.getByLabel('Current password', { exact: true }).fill('not my password');
    await page.getByLabel('New password', { exact: true }).fill(newPassword);
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByText('The current password is not correct.')).toBeVisible();

    await page.getByLabel('Current password', { exact: true }).fill(account.password);
    await page.getByLabel('New password', { exact: true }).fill(newPassword);
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('status')).toHaveText(
      'Your password is changed. Every other device is signed out.',
    );

    // This device stays signed in, the other one is out.
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();
    await other.reload();
    await expect(other.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await signIn(other, account.username, newPassword);
    await expect(other.getByRole('heading', { level: 1, name: 'Links' })).toBeVisible();
    await other.context().close();

    await expect.poll(() => changeNoticesTo(account.email)).toHaveLength(1);
  });

  test('lists the signed-in devices and signs one out', async ({
    page,
    account,
    browser,
    extraHTTPHeaders,
  }) => {
    await signedIn(page, account);
    const other = await otherDevice(browser, account, extraHTTPHeaders);

    await page.reload();
    await page.getByRole('link', { name: 'Manage devices' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Signed-in devices' })).toBeVisible();
    const devices = page.getByRole('main').getByRole('listitem');
    await expect(devices).toHaveCount(2);
    await expect(devices.first()).toContainText('This device');

    await devices
      .nth(1)
      .getByRole('button', { name: /^Sign out / })
      .click();
    await expect(page.getByRole('main').getByRole('status')).toHaveText(
      'The device is signed out.',
    );
    await expect(devices).toHaveCount(1);
    await expect(page.getByText('No other device is signed in.')).toBeVisible();

    await other.reload();
    await expect(other.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await other.context().close();
  });
});

/** The link of the latest mail to `address` with `subject`, once it has arrived. */
async function linkFrom(address: string, subject: string): Promise<string> {
  const withSubject = async () =>
    (await mailsTo(address)).filter((mail) => mail.subject === subject);
  await expect.poll(async () => (await withSubject()).length).toBeGreaterThan(0);
  const mail = (await withSubject()).at(-1);
  return /href="([^"]+)"/.exec(mail?.html ?? '')?.[1] ?? '';
}

test.describe('email address and username', () => {
  test('changes the email address after both addresses confirmed', async ({ page, account }) => {
    const newEmail = `new-${account.email}`;
    await signUp(page, account);
    // Confirm the address first, so the change asks the old address too.
    const verify = await linkFrom(account.email, `Confirm your email address for ${brandName}`);
    await page.goto(verify);
    await page.getByRole('button', { name: 'Confirm email address' }).click();
    // Wait for the confirmation: leaving the page earlier can cancel the request.
    await expect(
      page.getByRole('heading', { level: 1, name: 'Email address confirmed' }),
    ).toBeVisible();
    await page.goto('/login');
    await signIn(page, account.username, account.password);
    await expect(page.getByRole('heading', { level: 1, name: 'Links' })).toBeVisible();
    await page.goto('/account');

    await page.getByRole('link', { name: 'Change email address' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Change email address' }),
    ).toBeVisible();
    await page.getByLabel('New email address', { exact: true }).fill(newEmail);
    await page.getByLabel('Current password', { exact: true }).fill(account.password);
    await page.getByRole('button', { name: 'Send confirmation link' }).click();
    await expect(page.getByRole('heading', { name: 'Change in progress' })).toBeVisible();

    const first = await linkFrom(
      account.email,
      `Change the email address of your ${brandName} account?`,
    );
    expect(first.startsWith(`${appOrigin}/confirm-email-change?token=`)).toBe(true);
    await page.goto(first);
    await page.getByRole('button', { name: 'Confirm change' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Almost done' })).toBeVisible();

    const second = await linkFrom(newEmail, `Confirm your new email address for ${brandName}`);
    await page.goto(second);
    await page.getByRole('button', { name: 'Confirm new address' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Email address changed' }),
    ).toBeVisible();

    await page.goto('/account');
    await expect(page.getByRole('main')).toContainText(newEmail);
    await linkFrom(account.email, `The email address of your ${brandName} account was changed`);
  });

  test('renames the account', async ({ page, account }) => {
    await signedIn(page, account);
    await page.getByRole('link', { name: 'Change username' }).click();
    const field = page.getByLabel('New username', { exact: true });
    await field.fill(`${account.username}_x`);
    await page.getByRole('button', { name: 'Save username' }).click();
    await expect(page.getByRole('main').getByRole('status')).toHaveText(
      'Your username is changed.',
    );
    await expect(page.getByRole('main')).toContainText(`${account.username}_x`);
  });
});

/** The content of a download; a stream also works with a browser on another machine. */
async function text(download: Download): Promise<string> {
  return streamText(await download.createReadStream());
}

/** The parts of the downloaded file these tests look at. */
const exportedData = z.object({
  account: z.object({ username: z.string(), email: z.string() }),
  links: z.array(z.unknown()),
  sessions: z.array(z.object({ current: z.boolean() })),
});

test.describe('data and deletion', () => {
  test('downloads the data as a JSON file and stays on the account page', async ({
    page,
    account,
  }) => {
    await signedIn(page, account);
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download data' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/-data-\d{4}-\d{2}-\d{2}\.json$/);
    const exported = exportedData.parse(JSON.parse(await text(download)));
    expect(exported.account).toMatchObject({ username: account.username, email: account.email });
    expect(exported.links).toEqual([]);
    expect(exported.sessions).toContainEqual(expect.objectContaining({ current: true }));
    await expect(page).toHaveURL(`${appOrigin}/account`);
    await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();
  });

  test('deletes the account after password and username, everywhere', async ({
    page,
    account,
    browser,
    extraHTTPHeaders,
  }) => {
    await signedIn(page, account);
    const other = await otherDevice(browser, account, extraHTTPHeaders);
    await page.getByRole('link', { name: 'Delete account' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Delete account' })).toBeVisible();

    await page.getByLabel('Username', { exact: true }).fill(account.username);
    await page.getByLabel('Password', { exact: true }).fill('not the password');
    await page.getByRole('button', { name: 'Delete account for good' }).click();
    await expect(page.getByText('The password is not correct.')).toBeVisible();

    await page.getByLabel('Password', { exact: true }).fill(account.password);
    await page.getByRole('button', { name: 'Delete account for good' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('status')).toContainText(
      'Your account has been deleted',
    );
    await linkFrom(account.email, `Your ${brandName} account was deleted`);

    await other.reload();
    await expect(other.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await other.context().close();
    await signIn(page, account.username, account.password);
    await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  });
});

test.describe('API keys', () => {
  test('creates a key, shows it once, sends a notice and revokes it', async ({ page, account }) => {
    await signUp(page, account);
    const verify = await linkFrom(account.email, `Confirm your email address for ${brandName}`);
    await page.goto(verify);
    await page.getByRole('button', { name: 'Confirm email address' }).click();
    // Wait for the confirmation: leaving the page earlier can cancel the request.
    await expect(
      page.getByRole('heading', { level: 1, name: 'Email address confirmed' }),
    ).toBeVisible();
    await page.goto('/login');
    await signIn(page, account.username, account.password);
    await expect(page.getByRole('heading', { level: 1, name: 'Links' })).toBeVisible();
    await page.goto('/account');
    await page.getByRole('link', { name: 'Manage API keys' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'API keys' })).toBeVisible();

    await page.getByLabel('Name', { exact: true }).fill('Deploy script');
    await page.getByLabel('Read and write').check();
    await page.getByRole('button', { name: 'Create key' }).click();
    const field = page.getByLabel('API key: Deploy script');
    await expect(field).toHaveValue(
      /^[a-z]{2,8}_[2-9A-HJ-NP-Za-km-z]{8}_[2-9A-HJ-NP-Za-km-z]{32}$/,
    );
    const token = await field.inputValue();
    const visible = token.split('_').slice(0, 2).join('_');
    await expect(page.getByRole('main').getByRole('listitem')).toContainText(visible);
    await linkFrom(account.email, `A new API key for your ${brandName} account`);

    await page.reload();
    await expect(page.getByLabel('API key: Deploy script')).toHaveCount(0);
    await expect(page.getByRole('main')).not.toContainText(token);

    await page.getByRole('button', { name: 'Revoke Deploy script' }).click();
    await expect(page.getByRole('main').getByRole('status')).toHaveText(
      'The key is revoked. Programs that use it are refused from now on.',
    );
    await expect(page.getByRole('main')).toContainText('No active API keys.');
  });
});

test.describe('account without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('signs out all other devices', async ({ page, account, browser, extraHTTPHeaders }) => {
    await signedIn(page, account);
    const first = await otherDevice(browser, account, extraHTTPHeaders);
    const second = await otherDevice(browser, account, extraHTTPHeaders);

    await page.goto('/account/sessions');
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(3);
    await page.getByRole('button', { name: 'Sign out all other devices' }).click();
    await expect(page.getByRole('main').getByRole('status')).toHaveText(
      'All other devices are signed out.',
    );
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1);

    for (const other of [first, second]) {
      await other.reload();
      await expect(other.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
      await other.context().close();
    }
  });
  test('downloads the data and deletes the account', async ({ page, account }) => {
    await signedIn(page, account);
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download data' }).click();
    expect((await downloading).suggestedFilename()).toMatch(/\.json$/);

    await page.goto('/account/delete');
    await page.getByRole('button', { name: 'Delete account for good' }).click();
    await expect(page.getByText('Type your username.')).toBeVisible();
    await page.getByLabel('Username', { exact: true }).fill(account.username);
    await page.getByLabel('Password', { exact: true }).fill(account.password);
    await page.getByRole('button', { name: 'Delete account for good' }).click();
    await expect(page.getByRole('main').getByRole('status')).toContainText(
      'Your account has been deleted',
    );
  });
});
