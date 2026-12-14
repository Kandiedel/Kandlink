import { expect, signIn, signUp, test } from './fixtures.ts';
import { mailsTo } from './support/mail.ts';

import type { NewAccount } from './fixtures.ts';
import type { Page } from '@playwright/test';

// A fixed zone, so the expiry the tests type has a known meaning in the browser.
test.use({ timezoneId: 'Europe/Berlin' });

/** Signs up, confirms the address with the link from the mail and signs in. */
async function signInConfirmed(page: Page, account: NewAccount): Promise<void> {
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

/** The form to shorten a link, as reached from the dashboard. */
async function openNewLink(page: Page): Promise<void> {
  await page.goto('/links/new');
  await expect(page.getByRole('heading', { level: 1, name: 'Shorten a link' })).toBeVisible();
}

async function shorten(page: Page, targetUrl: string): Promise<void> {
  await page.getByLabel('Long URL', { exact: true }).fill(targetUrl);
  await page.getByRole('button', { name: 'Shorten' }).click();
  await expect(page.getByRole('status')).toHaveText('Your short link is ready.');
}

async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
}

/** The short link shown on the page of a link, e.g. `short.localhost:5193/abc2345`. */
async function shortText(page: Page): Promise<string> {
  const ticket = page.getByRole('region', { name: 'Short link' });
  return (await ticket.getByRole('link').textContent()) ?? '';
}

test.describe('links', () => {
  test('shortens a link, edits it and deletes it', async ({ page, account }) => {
    await signInConfirmed(page, account);
    await page.getByRole('link', { name: 'Shorten your first link' }).click();
    const longUrl = `https://example.com/articles/2027/a-rather-long-path?ref=${account.username}`;
    await shorten(page, longUrl);

    // The ticket puts the short link above the long one.
    const ticket = page.getByRole('region', { name: 'Short link' });
    await expect(ticket).toContainText(longUrl);
    const short = await shortText(page);
    expect(short).toMatch(/^short\.localhost:\d+\/[2-9A-HJ-NP-Za-km-z]{7}$/);
    await expect(ticket.getByRole('link')).toHaveAttribute('href', `http://${short}`);
    await expectNoHorizontalScroll(page);

    // The ledger on the start page has it.
    const code = short.split('/').at(-1) ?? '';
    await page.getByRole('link', { name: 'All links' }).click();
    const list = page.getByRole('region', { name: 'Your links' });
    await expect(list.getByText('1 link', { exact: true })).toBeVisible();
    await expect(list).toContainText(longUrl);
    await list.getByRole('link', { name: code, exact: true }).click();

    // Pause it and change the target.
    await page.getByRole('link', { name: 'Edit link' }).click();
    await page.getByLabel('Long URL', { exact: true }).fill('https://example.org/new');
    await page.getByLabel('Paused: visitors see a notice instead').check();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('status')).toHaveText('Your changes are saved.');
    await expect(page.getByRole('region', { name: 'Short link' })).toContainText(
      'https://example.org/new',
    );
    await expect(page.getByText('Paused', { exact: true })).toBeVisible();

    // Deleting needs the code.
    await page.getByRole('link', { name: 'Delete link' }).click();
    await page.getByLabel(`Type ${code} to confirm`).fill(`${code}x`);
    await page.getByRole('button', { name: 'Delete link' }).click();
    await expect(page.getByText('Type the code exactly as shown.')).toBeVisible();
    await page.getByLabel(`Type ${code} to confirm`).fill(code);
    await page.getByRole('button', { name: 'Delete link' }).click();
    await expect(page.getByRole('status')).toHaveText('The link was deleted.');
    await expect(page.getByRole('heading', { name: 'No links yet' })).toBeVisible();
  });

  test('takes an alias and an expiry in the browser time zone', async ({ page, account }) => {
    await signInConfirmed(page, account);
    const alias = account.username.replaceAll('_', '-');
    await openNewLink(page);
    await page.getByText('Alias, title and expiry').click();
    await expect(page.getByText('Time zone: Europe/Berlin.')).toBeVisible();
    await page.getByLabel('Custom alias (optional)').fill(alias);
    await page.getByLabel('Title (optional)').fill('Launch notes');
    await page.getByLabel('Expires (optional)').fill('2099-07-01T12:00');
    await shorten(page, 'example.com/launch');

    await expect(page.getByRole('heading', { level: 1, name: 'Launch notes' })).toBeVisible();
    expect(await shortText(page)).toMatch(new RegExp(`/${alias}$`));
    await expect(page.getByRole('region', { name: 'Short link' })).toContainText(
      'https://example.com/launch',
    );
    await expect(page.getByText('Alias', { exact: true })).toBeVisible();
    await expect(page.locator('time').first()).toHaveAttribute(
      'datetime',
      '2099-07-01T10:00:00.000Z',
    );

    // The edit form shows the expiry as typed, in the same zone.
    await page.getByRole('link', { name: 'Edit link' }).click();
    await expect(page.getByLabel('Expires (optional)')).toHaveValue('2099-07-01T12:00');

    // The same alias is taken now.
    await openNewLink(page);
    await page.getByText('Alias, title and expiry').click();
    await page.getByLabel('Custom alias (optional)').fill(alias);
    await page.getByLabel('Long URL', { exact: true }).fill('https://example.com/other');
    await page.getByRole('button', { name: 'Shorten' }).click();
    await expect(page.getByText('This alias is already taken. Choose another one.')).toBeVisible();
    await expect(page.getByLabel('Long URL', { exact: true })).toHaveValue(
      'https://example.com/other',
    );
  });

  test('reports invalid input next to the field', async ({ page, account }) => {
    await signInConfirmed(page, account);
    await openNewLink(page);
    await page.getByLabel('Long URL', { exact: true }).fill('javascript:alert(1)');
    await page.getByRole('button', { name: 'Shorten' }).click();
    await expect(
      page.getByText('Only web addresses starting with https:// or http:// can be shortened.'),
    ).toBeVisible();
    await expect(page.getByLabel('Long URL', { exact: true })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  test('asks unconfirmed accounts to confirm their address first', async ({ page, account }) => {
    await signUp(page, account);
    await page.goto('/login');
    await signIn(page, account.username, account.password);
    await expect(page.getByRole('region', { name: 'Confirm your email address' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'New link' })).toHaveCount(0);
    await openNewLink(page);
    await expect(page.getByRole('region', { name: 'Confirm your email address' })).toBeVisible();
    await expect(page.getByLabel('Long URL', { exact: true })).toHaveCount(0);
  });
});

test.describe('dashboard', () => {
  async function createAlias(page: Page, alias: string, targetUrl: string): Promise<void> {
    await openNewLink(page);
    await page.getByText('Alias, title and expiry').click();
    await page.getByLabel('Custom alias (optional)').fill(alias);
    await shorten(page, targetUrl);
  }

  test('searches, filters and sorts the ledger', async ({ page, account }) => {
    await signInConfirmed(page, account);
    const prefix = account.username.replaceAll('_', '-');
    await createAlias(page, `${prefix}-spring`, 'https://example.com/spring-sale');
    await createAlias(page, `${prefix}-autumn`, 'https://example.org/autumn');
    await page.getByRole('link', { name: 'Edit link' }).click();
    await page.getByLabel('Paused: visitors see a notice instead').check();
    await page.getByRole('button', { name: 'Save changes' }).click();
    // Wait for the save, or the next navigation can cancel it.
    await expect(page.getByRole('status')).toHaveText('Your changes are saved.');

    await page.goto('/');
    const list = page.getByRole('region', { name: 'Your links' });
    await expect(list.getByText('2 links', { exact: true })).toBeVisible();

    // The list updates while typing, without pressing Enter. That needs React's handlers, so
    // wait for hydration first: WebKit can otherwise fill the server-rendered field before it.
    const searchbox = page.getByRole('searchbox', { name: 'Search links' });
    await expect
      .poll(() =>
        searchbox.evaluate((element) =>
          Object.keys(element).some((key) => key.startsWith('__reactProps$')),
        ),
      )
      .toBe(true);
    await searchbox.fill('SPRING');
    await expect(page).toHaveURL(/\?q=SPRING$/);
    await expect(list.getByText('1 link', { exact: true })).toBeVisible();
    await expect(list.getByRole('link', { name: `${prefix}-spring` })).toBeVisible();

    await page
      .getByRole('navigation', { name: 'Show' })
      .getByRole('link', { name: 'Paused' })
      .click();
    await expect(page).toHaveURL(/\?q=SPRING&status=disabled$/);
    await expect(list.getByRole('heading', { name: 'No matching links' })).toBeVisible();
    await list.getByRole('link', { name: 'Show all links' }).click();
    await expect(page).toHaveURL(/\/$/);

    // The sort applies as soon as an option is chosen, without an extra button.
    await expect(page.getByRole('button', { name: 'Apply' })).toBeHidden();
    await page.getByLabel('Sort by').selectOption('code');
    await expect(page).toHaveURL(/\?sort=code$/);
    const codes = list.getByRole('cell').getByRole('link');
    await expect(codes.first()).toHaveText(`${prefix}-autumn`);
    await expect(list.getByRole('table').getByText('Paused', { exact: true })).toBeVisible();
  });
});

test.describe('links without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('shortens with an expiry in UTC and deletes', async ({ page, account }) => {
    await signInConfirmed(page, account);
    await openNewLink(page);
    await page.getByText('Alias, title and expiry').click();
    await expect(page.getByText('Time zone: UTC.')).toBeVisible();
    await page.getByLabel('Expires (optional)').fill('2099-07-01T12:00');
    await shorten(page, 'https://example.com/no-script');
    await expect(page.locator('time').first()).toHaveAttribute(
      'datetime',
      '2099-07-01T12:00:00.000Z',
    );
    await expect(page.locator('time').first()).toContainText('UTC');

    const code = (await shortText(page)).split('/').at(-1) ?? '';
    await page.getByRole('link', { name: 'Delete link' }).click();
    await page.getByLabel(`Type ${code} to confirm`).fill(code);
    await page.getByRole('button', { name: 'Delete link' }).click();
    await expect(page.getByRole('status')).toHaveText('The link was deleted.');
  });

  test('searches and filters the ledger', async ({ page, account }) => {
    await signInConfirmed(page, account);
    await openNewLink(page);
    await shorten(page, 'https://example.com/plain-html');
    await page.goto('/');
    await page.getByRole('searchbox', { name: 'Search links' }).fill('plain-html');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByText('1 link', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Expired' }).click();
    await expect(page).toHaveURL(/status=expired/);
    await expect(page.getByRole('heading', { name: 'No matching links' })).toBeVisible();
  });
});

test.describe('links layout', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('the link pages fit 320 px and keep touch targets at least 44 px', async ({
    page,
    account,
  }) => {
    await signInConfirmed(page, account);
    await openNewLink(page);
    await shorten(
      page,
      `https://example.com/${'a-very-long-segment-without-any-break/'.repeat(8)}end`,
    );
    const linkPage = page.url();
    const paths = ['/', '/links/new', '/account', linkPage, `${linkPage.split('?')[0] ?? ''}/edit`];
    paths.push(`${linkPage.split('?')[0] ?? ''}/delete`);
    for (const path of paths) {
      await page.goto(path);
      await page.locator('details').evaluateAll((elements) => {
        for (const element of elements) {
          element.setAttribute('open', '');
        }
      });
      await expectNoHorizontalScroll(page);
      const targets = page.locator(
        'a, button, summary, input:not([type="hidden"], [type="radio"]), label:has(input[type="radio"])',
      );
      for (const target of await targets.all()) {
        // Closed menus and the navigation of the other screen size are not shown.
        if (!(await target.isVisible())) {
          continue;
        }
        // An input with a fixed prefix (alias) is one control with its frame: measure that.
        const { height, width, name } = await target.evaluate((element) => {
          const control =
            element.matches('input') && element.previousElementSibling?.matches('[aria-hidden]')
              ? (element.parentElement ?? element)
              : element;
          const rect = control.getBoundingClientRect();
          return { height: rect.height, width: rect.width, name: element.outerHTML.slice(0, 80) };
        });
        expect(height, `${path}: ${name}`).toBeGreaterThanOrEqual(44);
        expect(width, `${path}: ${name}`).toBeGreaterThanOrEqual(44);
      }
    }
  });
});
