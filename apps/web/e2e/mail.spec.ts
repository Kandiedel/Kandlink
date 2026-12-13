import { expect, signIn, signUp, test } from './fixtures.ts';
import { appOrigin, brandName } from './support/environment.ts';
import { mailsTo } from './support/mail.ts';

import type { Page } from '@playwright/test';

/** Notices about a taken address, in either language; leaves out confirmation links. */
async function noticesTo(address: string) {
  const mails = await mailsTo(address);
  return mails.filter((mail) => /already exists|gibt es schon/.test(mail.subject));
}

async function confirmationLinksTo(address: string): Promise<string[]> {
  const mails = await mailsTo(address);
  return mails
    .filter((mail) => mail.subject.startsWith('Confirm your email address'))
    .map((mail) => /href="([^"]+)"/.exec(mail.html)?.[1] ?? '');
}

async function confirm(page: Page, link: string) {
  await page.goto(link);
  await page.getByRole('button', { name: 'Confirm email address' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Email address confirmed' }),
  ).toBeVisible();
}

test.describe('account mails', () => {
  test('tells the owner of a taken address, in the language of the form', async ({
    page,
    account,
  }) => {
    await signUp(page, account);
    expect(await noticesTo(account.email)).toEqual([]);

    // Someone else tries the same address, on the German page.
    await page.context().addCookies([{ name: 'lang', value: 'de', url: appOrigin }]);
    await page.goto('/signup');
    await page.getByLabel('E-Mail-Adresse', { exact: true }).fill(account.email.toUpperCase());
    await page.getByLabel('Benutzername', { exact: true }).fill(`${account.username}_2`);
    await page.getByLabel('Passwort', { exact: true }).fill(account.password);
    await page.getByRole('button', { name: 'Konto erstellen' }).click();
    // The same page as for a new address: the form reveals nothing.
    await expect(
      page.getByRole('heading', { level: 1, name: 'Schau in dein Postfach' }),
    ).toBeVisible();

    await expect.poll(() => noticesTo(account.email)).toHaveLength(1);
    const [mail] = await noticesTo(account.email);
    expect(mail?.subject).toBe(`Dein ${brandName}-Konto gibt es schon`);
    expect(mail?.from).toBe(`"${brandName}" <no-reply@mail.e2e.localhost>`);
    expect(mail?.text).toContain(`Hallo ${account.username},`);
    expect(mail?.text).toContain(`Anmelden: ${appOrigin}/login`);

    // The link in the mail leads to the sign-in page.
    const link = /href="([^"]+)"/.exec(mail?.html ?? '')?.[1];
    expect(link).toBe(`${appOrigin}/login`);
    await page.goto(link ?? '');
    await expect(page.getByRole('heading', { level: 1, name: 'Anmelden' })).toBeVisible();
  });

  test('sends the owner at most one notice, however often the address is tried', async ({
    page,
    account,
  }) => {
    const other = {
      ...account,
      email: `other-${account.email}`,
      username: `${account.username}_o`,
    };
    // Five sign-ups in all: the most one client address may make per hour.
    await signUp(page, account);
    await signUp(page, other);
    for (const attempt of [1, 2]) {
      await signUp(page, { ...account, username: `${account.username}_${String(attempt)}` });
    }
    // Mails are delivered in the order they were queued, so once the notice for the other
    // address has arrived, the worker has dealt with all attempts on the first one.
    await signUp(page, { ...other, username: `${other.username}_1` });
    await expect.poll(() => noticesTo(other.email)).toHaveLength(1);
    expect(await noticesTo(account.email)).toHaveLength(1);
  });

  test('confirms the address with the link from the mail', async ({ page, account }) => {
    await signUp(page, account);
    await expect.poll(() => confirmationLinksTo(account.email)).toHaveLength(1);
    const [link = ''] = await confirmationLinksTo(account.email);
    expect(link.startsWith(`${appOrigin}/verify-email?token=`)).toBe(true);

    await confirm(page, link);
    await page.getByRole('link', { name: 'Go to sign in' }).click();
    await signIn(page, account.username, account.password);
    await expect(page.getByRole('heading', { level: 1, name: 'Links' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Confirm your email address' })).toHaveCount(0);

    // The link works once, and says so as soon as it is opened again.
    await page.goto(link);
    await expect(page.getByRole('button', { name: 'Confirm email address' })).toHaveCount(0);
    await expect(
      page.getByRole('heading', { level: 1, name: 'This link no longer works' }),
    ).toBeVisible();
  });

  test('sends a new link from the start page and retires the old one', async ({
    page,
    account,
  }) => {
    await signUp(page, account);
    await page.goto('/login');
    await signIn(page, account.username, account.password);
    const notice = page.getByRole('region', { name: 'Confirm your email address' });
    await expect(notice).toContainText(account.email);
    await expect.poll(() => confirmationLinksTo(account.email)).toHaveLength(1);

    await notice.getByRole('button', { name: 'Send a new link' }).click();
    await expect(notice.getByRole('status')).toHaveText(/A new link is on its way/);
    await expect.poll(() => confirmationLinksTo(account.email)).toHaveLength(2);
    const [oldLink = '', newLink = ''] = await confirmationLinksTo(account.email);

    await page.goto(oldLink);
    await expect(page.getByRole('button', { name: 'Confirm email address' })).toHaveCount(0);
    await expect(
      page.getByRole('heading', { level: 1, name: 'This link no longer works' }),
    ).toBeVisible();
    await confirm(page, newLink);
    await page.getByRole('link', { name: 'Go to your links' }).click();
    await expect(notice).toHaveCount(0);
  });
});
