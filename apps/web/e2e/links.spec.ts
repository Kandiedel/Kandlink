import { expect, signIn, signInConfirmed, signUp, test } from './fixtures.ts';

import type { Page } from '@playwright/test';

// A fixed zone, so the expiry the tests type has a known meaning in the browser.
test.use({ timezoneId: 'Europe/Berlin' });

/** The form to shorten a link, as reached from the dashboard. */
async function openNewLink(page: Page): Promise<void> {
  await page.goto('/links/new');
  await expect(page.getByRole('heading', { level: 1, name: 'Shorten a link' })).toBeVisible();
}

async function shorten(page: Page, targetUrl: string): Promise<void> {
  await page.getByLabel('Long URL', { exact: true }).fill(targetUrl);
  await page.getByRole('button', { name: 'Shorten' }).click();
  await expect(page.getByRole('main').getByRole('status')).toHaveText('Your short link is ready.');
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
    // The ledger shows the address without its scheme.
    await expect(list).toContainText(longUrl.replace(/^https:\/\//, ''));
    // The code in the ledger opens the page of the link on every screen.
    await list.getByRole('link', { name: code, exact: true }).click();
    await expect(page).toHaveURL(/\/links\/[^/]+$/);

    // Pause it and change the target.
    await page.getByRole('link', { name: 'Edit link' }).click();
    await page.getByLabel('Long URL', { exact: true }).fill('https://example.org/new');
    await page.getByLabel('Paused: visitors see a notice instead').check();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('main').getByRole('status')).toHaveText('Your changes are saved.');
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
    await expect(page.getByRole('main').getByRole('status')).toHaveText('The link was deleted.');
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

  test('shows the statistics of a link and switches the range', async ({ page, account }) => {
    await signInConfirmed(page, account);
    await openNewLink(page);
    await shorten(page, 'https://example.com/stats');
    await page.getByRole('main').getByRole('link', { name: 'Statistics' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Statistics' })).toBeVisible();
    await expect(page.getByRole('link', { name: '30 days' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByText('Visitors per day, added up')).toBeVisible();
    await expect(page.getByText('No clicks in this time range yet.')).toBeVisible();
    await page.getByRole('link', { name: 'All time' }).click();
    await expect(page).toHaveURL(/\/stats\?range=all$/);
    await expect(page.getByRole('link', { name: 'All time' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.getByRole('link', { name: 'Back to the link' }).click();
    await expect(page.getByRole('region', { name: 'Short link' })).toBeVisible();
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
    await expect(page.getByRole('main').getByRole('status')).toHaveText('Your changes are saved.');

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
    // The URL changes before React renders the new list. Wait for it, or WebKit can pick the
    // sort in the old form, which still holds the search and the filter.
    await expect(list.getByText('2 links', { exact: true })).toBeVisible();
    await expect(searchbox).toHaveValue('');

    // The sort applies as soon as an option is chosen, without an extra button.
    await expect(page.getByRole('button', { name: 'Apply' })).toBeHidden();
    await page.getByLabel('Sorted by').selectOption('code');
    await expect(page).toHaveURL(/\?sort=code$/);
    const codes = list.getByRole('cell').getByRole('link');
    await expect(codes.first()).toHaveText(`${prefix}-autumn`);
    await expect(list.getByRole('table').getByText('Paused', { exact: true })).toBeVisible();
  });
});

test.describe('dashboard actions', () => {
  /** Records what the app copies, independent of the clipboard permissions of the browser. */
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const copied: string[] = [];
      Reflect.set(window, 'copied', copied);
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: (text: string) => {
            copied.push(text);
            return Promise.resolve();
          },
        },
      });
    });
  });

  async function copiedTexts(page: Page): Promise<unknown> {
    return page.evaluate((): unknown => Reflect.get(window, 'copied'));
  }

  test('creates, copies, shows the QR code and edits in dialogs', async ({ page, account }) => {
    await signInConfirmed(page, account);

    // The empty state opens the form in a dialog; errors stay in the dialog.
    await page.getByRole('link', { name: 'Shorten your first link' }).click();
    const create = page.getByRole('dialog', { name: 'Shorten a link' });
    await expect(create).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    await create.getByLabel('Long URL', { exact: true }).fill('not a url');
    await create.getByRole('button', { name: 'Shorten' }).click();
    await expect(
      create.getByText('Enter a complete web address, for example https://example.com/page.'),
    ).toBeVisible();
    await shorten(page, 'https://example.com/dialogs');
    const short = await shortText(page);
    const code = short.split('/').at(-1) ?? '';

    // The page of the link copies and shows the QR code with its download.
    await page.getByRole('button', { name: 'Copy short link' }).click();
    await expect(page.getByRole('status').filter({ hasText: `Copied ${short}` })).toBeVisible();
    expect(await copiedTexts(page)).toEqual([`http://${short}`]);
    const qr = page.getByRole('img', { name: `QR code for ${short}` });
    await expect(qr).toBeVisible();
    expect(await qr.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    await expect(page.getByRole('link', { name: 'Download SVG' })).toHaveAttribute(
      'href',
      /\/qr\.svg\?download=1$/,
    );

    // The row menu copies, shows the QR code and edits without leaving the list.
    await page.getByRole('link', { name: 'All links' }).click();
    const menuButton = page.getByRole('button', { name: `Actions for ${code}` });
    await menuButton.click();
    await page.getByRole('button', { name: 'Copy short link' }).click();
    await expect.poll(() => copiedTexts(page)).toEqual([`http://${short}`, `http://${short}`]);

    await menuButton.click();
    await page.getByRole('link', { name: 'QR code' }).click();
    const qrDialog = page.getByRole('dialog', { name: 'QR code' });
    await expect(qrDialog.getByRole('img', { name: `QR code for ${short}` })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(qrDialog).toHaveCount(0);
    await expect(menuButton).toBeFocused();

    await menuButton.click();
    await page.getByRole('link', { name: 'Edit', exact: true }).click();
    const edit = page.getByRole('dialog', { name: `Edit ${code}` });
    await edit.getByLabel('Long URL', { exact: true }).fill('https://example.org/edited');
    await edit.getByRole('button', { name: 'Save changes' }).click();
    // An edit from the list stays on the list: the dialog closes and a toast confirms it.
    await expect(edit).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole('status').filter({ hasText: 'Your changes are saved.' }),
    ).toBeVisible();
    await expect(page.getByRole('table')).toContainText('example.org/edited');
    await expect(menuButton).toBeFocused();
  });

  test('works with keyboard shortcuts', async ({ page, account, isMobile }) => {
    test.skip(isMobile, 'Single-key shortcuts need a hardware keyboard.');
    await signInConfirmed(page, account);
    await openNewLink(page);
    await shorten(page, 'https://example.com/first');
    await openNewLink(page);
    await shorten(page, 'https://example.com/second');
    await page.goto('/');
    const codes = page.getByRole('table').getByRole('cell').getByRole('link');
    const newest = (await codes.nth(0).textContent()) ?? '';

    await page.keyboard.press('j');
    await expect(codes.nth(0)).toBeFocused();
    await page.keyboard.press('j');
    await expect(codes.nth(1)).toBeFocused();
    await page.keyboard.press('k');
    await expect(codes.nth(0)).toBeFocused();

    await page.keyboard.press('c');
    await expect(page.getByRole('status').filter({ hasText: `/${newest}` })).toBeVisible();
    await page.keyboard.press('e');
    await expect(page.getByRole('dialog', { name: `Edit ${newest}` })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // The shortcuts work without any hint about them on the page.
    await expect(page.getByRole('button', { name: 'Keyboard shortcuts' })).toHaveCount(0);
    await page.keyboard.press('n');
    await expect(page.getByRole('dialog', { name: 'Shorten a link' })).toBeVisible();
    await page.keyboard.press('Escape');

    // Typing into the search never triggers a shortcut.
    const search = page.getByRole('searchbox', { name: 'Search links' });
    await expect(search).toHaveAttribute('aria-keyshortcuts', '/');
    await page.keyboard.press('/');
    await expect(search).toBeFocused();
    await page.keyboard.type('jen');
    await expect(search).toHaveValue('jen');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test.describe('statistics overview', () => {
  test('shows the overview of all links in its own section', async ({ page, account }) => {
    await signInConfirmed(page, account);
    await openNewLink(page);
    await shorten(page, 'https://example.com/overview');
    await page.goto('/');
    const statistics = page
      .getByRole('navigation', { name: 'App' })
      .getByRole('link', { name: 'Statistics', exact: true });
    await statistics.filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/stats$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Statistics' })).toBeVisible();
    await expect(
      page.getByText('None of your links was clicked in this time range.'),
    ).toBeVisible();
  });

  test('previews a link when its row is clicked', async ({ page, account, isMobile }) => {
    test.skip(isMobile, 'Phones have no room for the preview; the row opens the link page.');
    await signInConfirmed(page, account);
    await openNewLink(page);
    await shorten(page, 'https://example.com/preview');
    await page.goto('/');
    const target = page.getByRole('table').getByRole('cell', { name: 'example.com/preview' });
    // Nothing is selected on load.
    const preview = page.getByRole('complementary', { name: 'Selected' });
    await expect(page.getByRole('table')).toBeVisible();
    await expect(preview).toHaveCount(0);
    await target.click();
    await expect(preview).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    await expect(preview.getByRole('link', { name: 'Statistics' })).toBeVisible();
    await preview.getByRole('button', { name: 'Close' }).click();
    await expect(preview).toHaveCount(0);
    await target.click();
    await expect(preview).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(preview).toHaveCount(0);
  });

  test('opens the actions menu on a right click on a row', async ({ page, account, isMobile }) => {
    test.skip(isMobile, 'A right click needs a mouse.');
    await signInConfirmed(page, account);
    await openNewLink(page);
    await shorten(page, 'https://example.com/context');
    await page.goto('/');
    const cell = page.getByRole('table').getByRole('cell', { name: 'example.com/context' });
    const cellBox = await cell.boundingBox();
    expect(cellBox).not.toBeNull();
    const x = (cellBox?.x ?? 0) + 200;
    const y = (cellBox?.y ?? 0) + 10;
    await page.mouse.click(x, y, { button: 'right' });
    const menu = page.getByRole('group', { name: /^Actions for / });
    await expect(menu).toBeVisible();
    // The menu opens at the pointer: its top left corner is the cursor.
    const menuBox = await menu.boundingBox();
    expect(Math.abs((menuBox?.x ?? 0) - x)).toBeLessThan(2);
    expect(Math.abs((menuBox?.y ?? 0) - y)).toBeLessThan(2);
    // The pointer does not move the focus into the menu; the keyboard does.
    await expect(menu.getByRole('button').or(menu.getByRole('link')).first()).not.toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    const trigger = page.getByRole('button', { name: /^Actions for / });
    await trigger.click();
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('button').or(menu.getByRole('link')).first()).not.toBeFocused();
    await page.keyboard.press('Escape');
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(menu.getByRole('button').or(menu.getByRole('link')).first()).toBeFocused();
    await expect(page).toHaveURL(/\/$/);
  });

  test('deletes a link in a dialog once its code is typed', async ({ page, account, isMobile }) => {
    test.skip(isMobile, 'The row menu is shown the same way; desktop covers the dialog.');
    await signInConfirmed(page, account);
    await openNewLink(page);
    await shorten(page, 'https://example.com/dialog-delete');
    await page.goto('/');
    const code =
      (await page.getByRole('table').getByRole('cell').getByRole('link').first().textContent()) ??
      '';
    await page.getByRole('button', { name: `Actions for ${code}` }).click();
    await page.getByRole('link', { name: 'Delete' }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Delete link?' });
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    const confirm = dialog.getByRole('button', { name: 'Delete permanently' });
    // The button waits for the exact code.
    await expect(confirm).toBeDisabled();
    // A click outside closes it like Cancel; the link stays.
    await page.mouse.click(5, 5);
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: `Actions for ${code}` }).click();
    await page.getByRole('link', { name: 'Delete' }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Type the code to confirm').fill(`${code}x`);
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel('Type the code to confirm').fill(code);
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/deleted=1/);
    await expect(page.getByText('The link was deleted.')).toBeVisible();
    await expect(page.getByText(code, { exact: true })).toHaveCount(0);
  });

  test('creates a paused link from the dialog', async ({ page, account, isMobile }) => {
    test.skip(isMobile, 'Same form as the page; desktop covers the dialog.');
    await signInConfirmed(page, account);
    await openNewLink(page);
    await shorten(page, 'https://example.com/first-link');
    await page.goto('/');
    await page.getByRole('link', { name: 'New link' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Shorten a link' });
    await dialog.getByLabel('Long URL').fill('https://example.com/paused-link');
    await dialog.getByText('Alias, title and expiry').click();
    const active = dialog.getByLabel('Link is active');
    await expect(active).toBeChecked();
    await active.uncheck();
    // The buttons are in the footer of the dialog and still send the form.
    await dialog.getByRole('button', { name: 'Shorten' }).click();
    await expect(page.getByRole('main').getByRole('status')).toHaveText(
      'Your short link is ready.',
    );
    await expect(page.getByText('Paused', { exact: true })).toBeVisible();
  });

  test('keeps the dialog open when a text selection ends on the backdrop', async ({
    page,
    account,
    isMobile,
  }) => {
    test.skip(isMobile, 'Selecting text with the mouse needs a mouse.');
    await signInConfirmed(page, account);
    await page.goto('/');
    await page.getByRole('link', { name: 'Shorten your first link' }).click();
    const dialog = page.getByRole('dialog', { name: 'Shorten a link' });
    const field = dialog.getByLabel('Long URL');
    await field.fill('https://example.com/a-long-address-to-select');
    const box = await field.boundingBox();
    expect(box).not.toBeNull();
    const y = (box?.y ?? 0) + (box?.height ?? 0) / 2;
    await page.mouse.move((box?.x ?? 0) + 20, y);
    await page.mouse.down();
    // Dragging out of the dialog and letting go over the backdrop is no click on it.
    await page.mouse.move(5, y, { steps: 8 });
    await page.mouse.up();
    await expect(dialog).toBeVisible();
    // A real click on the backdrop still closes it.
    await page.mouse.click(5, 5);
    await expect(dialog).toHaveCount(0);
  });

  test('opens the page of a link from its row', async ({ page, account }) => {
    await signInConfirmed(page, account);
    await openNewLink(page);
    await shorten(page, 'https://example.com/row');
    await page.goto('/');
    await page.getByRole('table').getByRole('cell').getByRole('link').first().click();
    await expect(page).toHaveURL(/\/links\/[^/]+$/);
    await expect(page.getByRole('region', { name: 'Short link' })).toBeVisible();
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
    await expect(page.getByRole('main').getByRole('status')).toHaveText('The link was deleted.');
  });

  test('shows the QR code on the page of the link', async ({ page, account }) => {
    await signInConfirmed(page, account);
    await openNewLink(page);
    await shorten(page, 'https://example.com/qr-without-script');
    const short = await shortText(page);
    const code = short.split('/').at(-1) ?? '';
    await page.goto('/');
    await page.getByRole('button', { name: `Actions for ${code}` }).click();
    await page.getByRole('link', { name: 'QR code' }).click();
    await expect(page).toHaveURL(/\/links\/[0-9a-f-]+#qr$/);
    const qr = page.getByRole('img', { name: `QR code for ${short}` });
    await expect(qr).toBeVisible();
    expect(await qr.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    await expect(page.getByRole('button', { name: 'Copy short link' })).toHaveCount(0);
  });

  test('switches the time range of the statistics', async ({ page, account }) => {
    await signInConfirmed(page, account);
    await openNewLink(page);
    await shorten(page, 'https://example.com/stats-without-script');
    await page.getByRole('main').getByRole('link', { name: 'Statistics' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Statistics' })).toBeVisible();
    await expect(page.getByText('No clicks in this time range yet.')).toBeVisible();
    await page.getByRole('link', { name: '24 hours' }).click();
    await expect(page).toHaveURL(/\/stats\?range=24h$/);
    await expect(page.getByRole('link', { name: '24 hours' })).toHaveAttribute(
      'aria-current',
      'page',
    );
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
    const paths = [
      '/',
      '/stats',
      '/links/new',
      '/account',
      '/account/password',
      '/account/sessions',
      '/account/username',
      '/account/email',
      '/account/delete',
      '/account/api-keys',
      linkPage,
      `${linkPage.split('?')[0] ?? ''}/edit`,
    ];
    paths.push(`${linkPage.split('?')[0] ?? ''}/delete`, `${linkPage.split('?')[0] ?? ''}/stats`);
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
        const { height, width, name, inFooter } = await target.evaluate((element) => {
          const control =
            element.matches('input') && element.previousElementSibling?.matches('[aria-hidden]')
              ? (element.parentElement ?? element)
              : element;
          const rect = control.getBoundingClientRect();
          return {
            height: rect.height,
            width: rect.width,
            name: element.outerHTML.slice(0, 80),
            inFooter: element.closest('footer') !== null,
          };
        });
        expect(height, `${path}: ${name}`).toBeGreaterThanOrEqual(44);
        // The footer is the website's: short words and switches, 44 px tall but only as wide
        // as WCAG 2.5.8 asks (24 px), as on the website itself.
        expect(width, `${path}: ${name}`).toBeGreaterThanOrEqual(inFooter ? 24 : 44);
      }
    }
  });
});
