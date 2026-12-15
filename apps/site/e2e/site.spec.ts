import { appOrigin, siteOrigin } from './support/environment.ts';
import { expect, horizontalOverflow, test } from './fixtures.ts';

test('the start page leads into the app, without a navigation bar', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const header = page.getByRole('banner');
  await expect(header.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    `${appOrigin}/login`,
  );
  await expect(header.getByRole('navigation')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Create an account' })).toHaveAttribute(
    'href',
    `${appOrigin}/signup`,
  );
  expect(await horizontalOverflow(page)).toBe(0);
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
