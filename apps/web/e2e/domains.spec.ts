import { randomBytes } from 'node:crypto';

import { expect, grantAdmin, signInConfirmed, test } from './fixtures.ts';

import type { Page } from '@playwright/test';

async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    // The scrollbar's reserved room can make the difference negative.
    () => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
  );
  expect(overflow).toBe(0);
}

/** A domain of its own for every test: the list is shared by all of them. */
function uniqueDomain(): string {
  return `blocked-${randomBytes(4).toString('hex')}.example`;
}

/** Creates a link and returns the address of its page in the dashboard. */
async function createLink(page: Page, targetUrl: string): Promise<string> {
  await page.goto('/links/new');
  await page.getByLabel('Long URL', { exact: true }).fill(targetUrl);
  await page.getByRole('button', { name: 'Shorten' }).click();
  await expect(page.getByRole('main').getByRole('status')).toHaveText('Your short link is ready.');
  return new URL(page.url()).pathname;
}

async function blockDomain(page: Page, domain: string): Promise<void> {
  await page.goto('/admin/domains');
  await page.getByLabel('Domain', { exact: true }).fill(`https://${domain}/login`);
  await page.getByLabel('Reason', { exact: true }).selectOption('phishing');
  await page.getByLabel('Internal note (optional)').fill('Seen in a report');
  await page.getByRole('button', { name: 'Block domain' }).click();
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    /The domain is on the list\./,
  );
  await expect(page.getByRole('heading', { level: 3, name: domain })).toBeVisible();
}

test.describe('blocked domains', () => {
  test('block the links to a domain until an admin removes it again', async ({ page, account }) => {
    await signInConfirmed(page, account);
    await grantAdmin(account.username);
    const domain = uniqueDomain();
    const linkPage = await createLink(page, `https://shop.${domain}/offer`);

    await page.goto('/account');
    await page.getByRole('link', { name: 'Blocked domains' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Blocked domains' })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await blockDomain(page, domain);
    await expectNoHorizontalScroll(page);

    await page.goto(linkPage);
    await expect(page.getByRole('heading', { name: 'This link is blocked' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0);

    await page.goto('/links/new');
    await page.getByLabel('Long URL', { exact: true }).fill(`${domain}/other`);
    await page.getByRole('button', { name: 'Shorten' }).click();
    await expect(page.getByText('Links to this domain cannot be shortened.')).toBeVisible();

    await page.goto(`/admin/domains?q=${domain}`);
    await page.getByRole('button', { name: `Remove ${domain}` }).click();
    const dialog = page.getByRole('dialog', { name: `Remove ${domain}?` });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Remove domain' }).click();
    await expect(page.getByRole('main').getByRole('status')).toHaveText(
      /The domain is off the list\./,
    );
    await expect(dialog).toHaveCount(0);

    await page.goto(linkPage);
    await expect(page.getByRole('heading', { name: 'This link is blocked' })).toHaveCount(0);
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('removes a domain after asking on a page of its own', async ({ page, account }) => {
    await signInConfirmed(page, account);
    await grantAdmin(account.username);
    const domain = uniqueDomain();
    await blockDomain(page, domain);

    await page.getByRole('link', { name: `Remove ${domain}` }).click();
    await expect(page.getByRole('heading', { level: 1, name: `Remove ${domain}?` })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.getByRole('button', { name: 'Remove domain' }).click();
    await expect(page.getByRole('main').getByRole('status')).toHaveText(
      /The domain is off the list\./,
    );
  });
});
