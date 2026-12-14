import { expect, signIn, signUp, test } from './fixtures.ts';
import { appOrigin, brandName } from './support/environment.ts';
import { mailsTo } from './support/mail.ts';

import type { NewAccount } from './fixtures.ts';
import type { Browser, Page } from '@playwright/test';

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
});
