import { expect, signInConfirmed, test } from './fixtures.ts';

// Headless browsers hide the scrollbars, which hides what this test is about.
test.use({
  viewport: { width: 1280, height: 600 },
  launchOptions: {
    ignoreDefaultArgs: ['--hide-scrollbars'],
  },
});

test('keeps the page in place while a dialog hides the scrollbar', async ({
  page,
  account,
  isMobile,
}) => {
  test.skip(isMobile, 'Phones have overlay scrollbars that take no room.');
  await signInConfirmed(page, account);
  await page.goto('/links/new');
  await page.getByLabel('Long URL', { exact: true }).fill('https://example.com/steady');
  await page.getByRole('button', { name: 'Shorten' }).click();
  await expect(page.getByRole('main').getByRole('status')).toHaveText('Your short link is ready.');
  // The link that opens the dialog is a plain link until React has taken over the page.
  await expect
    .poll(() =>
      page
        .getByRole('main')
        .evaluate((element) => Object.keys(element).some((key) => key.startsWith('__reactProps$'))),
    )
    .toBe(true);
  const scrollbar = () =>
    page.evaluate(() => window.innerWidth - document.documentElement.clientWidth);
  const heading = page.getByRole('heading', { level: 2, name: 'Statistics' });
  // The page is taller than the window and has a scrollbar, or this test shows nothing.
  expect(await scrollbar()).toBeGreaterThan(0);
  const before = await heading.boundingBox();
  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await scrollbar()).toBe(0);
  expect(await heading.boundingBox()).toEqual(before);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await heading.boundingBox()).toEqual(before);
});
