import { expect, signInConfirmed, test } from './fixtures.ts';
import { abuseReportAddress, appOrigin } from './support/environment.ts';
import { mailsTo } from './support/mail.ts';

import type { Page } from '@playwright/test';

async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    // The scrollbar's reserved room can make the difference negative.
    () => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
  );
  expect(overflow).toBe(0);
}

/** Creates a link and returns its short link as shown, e.g. `short.localhost:5193/abc2345`. */
async function createLink(page: Page): Promise<string> {
  await page.goto('/links/new');
  await page.getByLabel('Long URL', { exact: true }).fill('https://example.com/prize');
  await page.getByRole('button', { name: 'Shorten' }).click();
  await expect(page.getByRole('main').getByRole('status')).toHaveText('Your short link is ready.');
  const ticket = page.getByRole('region', { name: 'Short link' });
  return (await ticket.getByRole('heading', { level: 1 }).getByRole('link').textContent()) ?? '';
}

async function fillReport(page: Page, link: string): Promise<void> {
  await page.getByLabel('Short link', { exact: true }).fill(link);
  await page.getByLabel('What is wrong with it?').selectOption('phishing');
  await page.getByLabel('Details (optional)').fill('It asks for my bank login.');
}

test.describe('report form', () => {
  test('takes a report without an account and tells the operators', async ({
    page,
    account,
    browser,
    extraHTTPHeaders,
  }) => {
    await signInConfirmed(page, account);
    const shortLink = await createLink(page);
    const code = shortLink.slice(shortLink.lastIndexOf('/') + 1);

    // Someone else, without an account, comes from the error page of the link.
    const visitor = await browser.newContext({
      baseURL: appOrigin,
      extraHTTPHeaders: extraHTTPHeaders ?? {},
    });
    const other = await visitor.newPage();
    await other.goto(`/report?code=${code}`);
    await expect(other.getByRole('heading', { level: 1, name: 'Report abuse' })).toBeVisible();
    await expect(other.getByLabel('Short link', { exact: true })).toHaveValue(shortLink);
    // The hidden field is out of reach for assistive technology.
    await expect(other.getByRole('textbox', { name: 'Leave this field empty' })).toHaveCount(0);
    await expectNoHorizontalScroll(other);

    await fillReport(other, shortLink);
    await other.getByRole('button', { name: 'Send report' }).click();
    await expect(other.getByRole('heading', { level: 1, name: 'Thank you' })).toBeVisible();
    await expect(other.getByRole('status')).toHaveText(/We received your report/);
    await visitor.close();

    await expect
      .poll(async () =>
        (await mailsTo(abuseReportAddress)).filter((mail) => mail.text.includes(shortLink)),
      )
      .toHaveLength(1);
    const [mail] = (await mailsTo(abuseReportAddress)).filter((entry) =>
      entry.text.includes(shortLink),
    );
    expect(mail?.subject).toBe(`New report about ${shortLink}`);
    expect(mail?.text).toContain('Category: Phishing.');
    // What the reporter wrote stays in the admin area.
    expect(mail?.text).not.toContain('bank login');
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('shows what is missing, then thanks for the report', async ({ page }) => {
    await page.goto('/report');
    await page.getByRole('button', { name: 'Send report' }).click();
    await expect(page.getByText('Enter the short link.')).toBeVisible();
    await expect(page.getByText('Choose a category.')).toBeVisible();

    // A code that leads nowhere is thanked for like any other.
    await fillReport(page, 'Abc2345');
    await page.getByRole('button', { name: 'Send report' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Thank you' })).toBeVisible();
    await page.getByRole('link', { name: 'Report another link' }).click();
    await expect(page.getByLabel('Short link', { exact: true })).toHaveValue('');
  });
});
