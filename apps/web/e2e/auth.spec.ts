import { expect, signIn, signUp, test } from './fixtures.ts';

import type { Page } from '@playwright/test';

/** Path and query of the current page, independent of the origin. */
function location(page: Page): string {
  const url = new URL(page.url());
  return `${url.pathname}${url.search}`;
}

async function expectLocation(page: Page, expected: string): Promise<void> {
  await expect.poll(() => location(page)).toBe(expected);
}

async function sessionCookie(page: Page) {
  const cookies = await page.context().cookies();
  return cookies.find((cookie) => cookie.name === 'session');
}

/** Sign-up, sign-in and sign-out from the visitor's first request to the last. */
async function completeJourney(page: Page, account: Parameters<typeof signUp>[1]) {
  await page.goto('/');
  await expectLocation(page, '/login');
  await page.getByRole('link', { name: 'Create an account' }).click();
  await expectLocation(page, '/signup');

  await signUp(page, account);
  await page.getByRole('link', { name: 'Go to sign in' }).click();
  await expectLocation(page, '/login');

  await signIn(page, account.username, account.password);
  await expectLocation(page, '/');
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expectLocation(page, '/account');
  await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();
  await expect(page.getByRole('main')).toContainText(account.username);
  expect(await sessionCookie(page)).toMatchObject({ httpOnly: true, sameSite: 'Lax' });

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expectLocation(page, '/login');
  expect(await sessionCookie(page)).toBeUndefined();
  await page.goto('/');
  await expectLocation(page, '/login');
}

test.describe('accounts', () => {
  test('sign up, sign in and sign out', async ({ page, account }) => {
    await completeJourney(page, account);
  });

  test('returns to the requested page after signing in', async ({ page, account }) => {
    await signUp(page, account);
    await page.goto('/?view=all');
    await expectLocation(page, '/login?redirectTo=%2F%3Fview%3Dall');
    await signIn(page, account.email.toUpperCase(), account.password);
    await expectLocation(page, '/?view=all');
  });

  test('reports invalid sign-up fields next to them', async ({ page }) => {
    await page.goto('/signup');
    const email = page.getByLabel('Email address', { exact: true });
    const username = page.getByLabel('Username', { exact: true });
    const password = page.getByLabel('Password', { exact: true });
    await email.fill('not-an-address');
    await username.fill('No!');
    await password.fill('short');
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page.getByText('Enter a valid email address')).toBeVisible();
    await expect(page.getByText('Use 3 to 30 lowercase letters')).toBeVisible();
    await expect(page.getByText('Use at least 12 characters.')).toBeVisible();
    for (const field of [email, username, password]) {
      await expect(field).toHaveAttribute('aria-invalid', 'true');
    }
    await expect(email).toHaveValue('not-an-address');
  });

  test('answers a wrong password and an unknown account alike', async ({ page, account }) => {
    await signUp(page, account);
    const alert = page.getByRole('alert');
    for (const [identifier, password] of [
      [account.username, 'not the right password'],
      ['nobody_here', account.password],
    ] as const) {
      await page.goto('/login');
      await signIn(page, identifier, password);
      await expect(alert).toHaveText('The email address, username or password is not correct.');
      await expectLocation(page, '/login');
    }
    expect(await sessionCookie(page)).toBeUndefined();
  });

  test('asks for empty sign-in fields', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Enter your email address or username.')).toBeVisible();
    await expect(page.getByText('Enter your password.')).toBeVisible();
  });

  test('switches the language before signing in', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Deutsch' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Anmelden' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('sign up, sign in and sign out', async ({ page, account }) => {
    await completeJourney(page, account);
  });
});

test.describe('layout', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  for (const path of ['/login', '/signup', '/forgot-password']) {
    test(`${path} fits 320 px and keeps touch targets at least 44 px`, async ({ page }) => {
      await page.goto(path);
      const overflow = await page.evaluate(
        // The scrollbar's reserved room can make the difference negative.
        () =>
          Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      );
      expect(overflow).toBe(0);

      const targets = page.locator('a, button, input:not([type="hidden"])');
      for (const target of await targets.all()) {
        const box = await target.boundingBox();
        const name = await target.evaluate((element) => element.outerHTML.slice(0, 80));
        expect(box, name).not.toBeNull();
        // The footer is the website's: its words and switches are short, so they are 44 px
        // tall but only as wide as WCAG 2.5.8 asks (24 px), as on the website itself.
        const inFooter = await target.evaluate((element) => element.closest('footer') !== null);
        expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(44);
        expect(box?.width ?? 0, name).toBeGreaterThanOrEqual(inFooter ? 24 : 44);
      }
    });
  }
});
