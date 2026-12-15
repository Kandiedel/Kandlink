import { appOrigin, e2ePort, siteOrigin } from './support/environment.ts';
import { expect, horizontalOverflow, test } from './fixtures.ts';

import type { Page } from '@playwright/test';

test('the start page leads into the app, without a navigation bar', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Everything runs to one point.' }),
  ).toBeVisible();
  const header = page.getByRole('banner');
  await expect(header.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    `${appOrigin}/login`,
  );
  await expect(header.getByRole('navigation')).toHaveCount(0);
  await expect(
    page.getByRole('img', { name: /^An address of 113 characters becomes the short link/ }),
  ).toBeVisible();
  for (const name of [
    'Three steps, one link.',
    'We count clicks, not people.',
    'The same links, over REST.',
  ]) {
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
  }
  await expect(
    page.getByRole('figure', { name: 'Example: create a link through the API' }),
  ).toContainText(`curl -X POST http://api.e2e.localhost:${String(e2ePort + 2)}/v1/links`);
  expect(await horizontalOverflow(page)).toBe(0);
});

test('the start page fits a 320 px wide screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Shorten' });
  await expect(button).toBeVisible();
  expect(await horizontalOverflow(page)).toBe(0);
  expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
});

/** Answers every request to the web app, which does not run here, and records its URL. */
async function captureAppRequests(page: Page): Promise<string[]> {
  const requests: string[] = [];
  await page.route(`${appOrigin}/**`, async (route) => {
    requests.push(route.request().url());
    await route.fulfill({ status: 200, contentType: 'text/plain', body: 'app' });
  });
  return requests;
}

test('the hero form hands the long URL to the app', async ({ page }) => {
  const requests = await captureAppRequests(page);
  await page.goto('/');
  const url = 'https://example.org/a/long/path?with=parameters&and=more';
  await page.getByRole('textbox', { name: 'Long URL' }).fill(url);
  await page.getByRole('button', { name: 'Shorten' }).click();
  await expect(page).toHaveURL(`${appOrigin}/links/new?${new URLSearchParams({ url }).toString()}`);
  expect(requests).toHaveLength(1);
});

test('the hero form works without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL: siteOrigin });
  const page = await context.newPage();
  const requests = await captureAppRequests(page);
  await page.goto('/');
  const field = page.getByRole('textbox', { name: 'Long URL' });
  await field.fill('https://example.org/no-script');
  await field.press('Enter');
  await expect(page).toHaveURL(
    `${appOrigin}/links/new?url=${encodeURIComponent('https://example.org/no-script')}`,
  );
  expect(requests).toHaveLength(1);
  await context.close();
});

test('the footer leads to the legal pages, the imprint to abuse reports', async ({ page }) => {
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('link', { name: 'Docs' })).toHaveAttribute('href', '/docs');
  await expect(footer.getByRole('link', { name: 'API' })).toHaveAttribute('href', '/docs/api');
  await expect(footer.getByText('a Parent product')).toBeVisible();
  expect(await horizontalOverflow(page)).toBe(0);
  await footer.getByRole('link', { name: 'Imprint' }).click();
  await expect(page).toHaveURL(`${siteOrigin}/imprint`);
  await expect(page.getByRole('heading', { level: 1, name: 'Imprint' })).toBeVisible();
  await expect(page.getByText('This page is a template.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'report the link' })).toHaveAttribute(
    'href',
    `${appOrigin}/report`,
  );
  expect(await horizontalOverflow(page)).toBe(0);

  await footer.getByRole('link', { name: 'Privacy' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'DB-IP' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBe(0);
});

test('language and theme switch on the server and stay chosen', async ({ page }) => {
  await page.goto('/privacy');
  await page.getByRole('button', { name: 'Deutsch' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page).toHaveURL(`${siteOrigin}/privacy`);
  await expect(page.getByRole('heading', { level: 1, name: 'Datenschutz' })).toBeVisible();

  await expect(page.getByRole('button', { name: 'System' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Hell' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('button', { name: 'Hell' })).toHaveAttribute('aria-pressed', 'true');

  await page.goto('/imprint');
  await expect(page.getByRole('heading', { level: 1, name: 'Impressum' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('button', { name: 'Deutsch' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('the switchers work without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL: siteOrigin });
  const page = await context.newPage();
  await page.goto('/imprint');
  await page.getByRole('button', { name: 'Deutsch' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Impressum' })).toBeVisible();
  await context.close();
});

test('unknown pages get the designed 404 page', async ({ page }) => {
  const response = await page.goto('/no-such-page');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to the start page' })).toBeVisible();
});
