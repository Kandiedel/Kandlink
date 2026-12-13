import { expect, signUp, test } from './fixtures.ts';
import { appOrigin, brandName } from './support/environment.ts';
import { mailsTo } from './support/mail.ts';

test.describe('account mails', () => {
  test('tells the owner of a taken address, in the language of the form', async ({
    page,
    account,
  }) => {
    await signUp(page, account);
    expect(await mailsTo(account.email)).toEqual([]);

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

    await expect.poll(() => mailsTo(account.email)).toHaveLength(1);
    const [mail] = await mailsTo(account.email);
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
    await expect.poll(() => mailsTo(other.email)).toHaveLength(1);
    expect(await mailsTo(account.email)).toHaveLength(1);
  });
});
