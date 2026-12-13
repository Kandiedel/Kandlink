import { expect, signIn, signUp, test } from './fixtures.ts';
import { appOrigin, brandName } from './support/environment.ts';
import { mailsTo } from './support/mail.ts';

import type { Page } from '@playwright/test';

async function resetLinksTo(address: string): Promise<string[]> {
  const mails = await mailsTo(address);
  return mails
    .filter((mail) => mail.subject === `Reset your ${brandName} password`)
    .map((mail) => /href="([^"]+)"/.exec(mail.html)?.[1] ?? '');
}

async function changeNoticesTo(address: string) {
  const mails = await mailsTo(address);
  return mails.filter((mail) => mail.subject === `Your ${brandName} password was changed`);
}

async function requestLink(page: Page, email: string) {
  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Reset your password' })).toBeVisible();
  await page.getByLabel('Email address', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Send link' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Check your inbox' })).toBeVisible();
}

test.describe('password reset', () => {
  test('sets a new password with the link from the mail and signs out everywhere', async ({
    page,
    account,
    browser,
    extraHTTPHeaders,
  }) => {
    const newPassword = `${account.password} renewed`;
    await signUp(page, account);

    // Another device is still signed in with the old password.
    const otherDevice = await browser.newContext({
      baseURL: appOrigin,
      extraHTTPHeaders: extraHTTPHeaders ?? {},
    });
    const other = await otherDevice.newPage();
    await other.goto('/login');
    await signIn(other, account.username, account.password);
    await expect(other.getByRole('heading', { level: 1, name: 'Links' })).toBeVisible();

    await requestLink(page, account.email);
    await expect.poll(() => resetLinksTo(account.email)).toHaveLength(1);
    const [link = ''] = await resetLinksTo(account.email);
    expect(link.startsWith(`${appOrigin}/reset-password?token=`)).toBe(true);

    await page.goto(link);
    await page.getByLabel('New password', { exact: true }).fill(newPassword);
    await page.getByRole('button', { name: 'Save new password' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText(/Your password has been changed/);

    await other.reload();
    await expect(other.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await otherDevice.close();

    await signIn(page, account.username, account.password);
    await expect(page.getByRole('alert')).toHaveText(/not correct/);
    await signIn(page, account.username, newPassword);
    await expect(page.getByRole('heading', { level: 1, name: 'Links' })).toBeVisible();
    // The link came from the inbox, so the address is confirmed now.
    await expect(page.getByRole('region', { name: 'Confirm your email address' })).toHaveCount(0);

    await expect.poll(() => changeNoticesTo(account.email)).toHaveLength(1);
    const [notice] = await changeNoticesTo(account.email);
    expect(notice?.text).toContain(`Reset password: ${appOrigin}/forgot-password`);

    // The link works once.
    await page.goto(link);
    await expect(
      page.getByRole('heading', { level: 1, name: 'This link no longer works' }),
    ).toBeVisible();
    await expect(page.getByLabel('New password', { exact: true })).toHaveCount(0);
  });

  test('answers an unknown address like a known one, and limits requests', async ({
    page,
    account,
  }) => {
    // Five requests per client address and hour.
    for (let request = 0; request < 5; request += 1) {
      await requestLink(page, account.email);
    }
    expect(await mailsTo(account.email)).toEqual([]);

    await page.goto('/forgot-password');
    await page.getByLabel('Email address', { exact: true }).fill(account.email);
    await page.getByRole('button', { name: 'Send link' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Too many requests' })).toBeVisible();
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('requests a link and sets a new password, after a refused one', async ({
    page,
    account,
  }) => {
    await signUp(page, account);
    await requestLink(page, account.email);
    await expect.poll(() => resetLinksTo(account.email)).toHaveLength(1);
    const [link = ''] = await resetLinksTo(account.email);

    await page.goto(link);
    await page.getByLabel('New password', { exact: true }).fill('too short');
    await page.getByRole('button', { name: 'Save new password' }).click();
    await expect(page.getByText('Use at least 12 characters.')).toBeVisible();

    await page.getByLabel('New password', { exact: true }).fill(`${account.password} renewed`);
    await page.getByRole('button', { name: 'Save new password' }).click();
    await expect(page.getByRole('status')).toHaveText(/Your password has been changed/);
    await signIn(page, account.username, `${account.password} renewed`);
    await expect(page.getByRole('heading', { level: 1, name: 'Links' })).toBeVisible();
  });
});
