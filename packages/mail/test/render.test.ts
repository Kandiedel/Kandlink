import { describe, expect, it } from 'vitest';

import { createMailRenderer } from '../src/render.ts';

import type { AccountExistsMail } from '@kandlink/core';

const render = createMailRenderer({ name: 'Testbrand', parentName: 'Parent' });

const content: AccountExistsMail = {
  kind: 'account_exists',
  username: 'finn',
  signInUrl: 'https://app.example.com/login',
};

describe('account exists mail', () => {
  it('renders the English mail as HTML and plain text', () => {
    const mail = render(content, 'en');
    expect(mail.subject).toBe('Your Testbrand account already exists');
    expect(mail.html).toContain('<html lang="en">');
    expect(mail.html).toContain('Hi finn,');
    expect(mail.html).toContain('href="https://app.example.com/login"');
    expect(mail.html).toContain('Testbrand · a Parent product');
    expect(mail.text).toBe(
      `${[
        'Hi finn,',
        'Someone just tried to create a new Testbrand account with this email address. Your existing account is unchanged, and no new account was created.',
        'If that was you, sign in with your existing account.',
        'Sign in: https://app.example.com/login',
        'If it was not you, you can ignore this email. Nobody gets access to your account this way.',
        '--\nYou are receiving this email because a Testbrand account uses this address.\nTestbrand · a Parent product',
      ].join('\n\n')}\n`,
    );
  });

  it('renders the German mail', () => {
    const mail = render(content, 'de');
    expect(mail.subject).toBe('Dein Testbrand-Konto gibt es schon');
    expect(mail.html).toContain('<html lang="de">');
    expect(mail.html).toContain('Hallo finn,');
    expect(mail.text).toContain('Anmelden: https://app.example.com/login');
    expect(mail.text).toContain('Testbrand · ein Produkt von Parent');
  });

  it('escapes values in the HTML version', () => {
    const mail = render({ ...content, signInUrl: 'https://app.example.com/login?a=1&b="2"' }, 'en');
    expect(mail.html).toContain('href="https://app.example.com/login?a=1&amp;b=&quot;2&quot;"');
    expect(mail.html).not.toContain('b="2"');
  });

  it('refuses links that are not web addresses', () => {
    expect(() => render({ ...content, signInUrl: 'javascript:alert(1)' }, 'en')).toThrow(TypeError);
  });
});

describe('email verification mail', () => {
  const verification = {
    kind: 'email_verification',
    username: 'finn',
    verifyUrl: 'https://app.example.com/verify-email?token=abc_DEF-123',
    validForHours: 24,
  } as const;

  it('renders the link and its validity in English', () => {
    const mail = render(verification, 'en');
    expect(mail.subject).toBe('Confirm your email address for Testbrand');
    expect(mail.html).toContain('href="https://app.example.com/verify-email?token=abc_DEF-123"');
    expect(mail.text).toContain(
      'Confirm email address: https://app.example.com/verify-email?token=abc_DEF-123',
    );
    expect(mail.text).toContain('The link works once and for 24 hours.');
  });

  it('renders the German mail with the singular for one hour', () => {
    const mail = render({ ...verification, validForHours: 1 }, 'de');
    expect(mail.subject).toBe('Bestätige deine E-Mail-Adresse für Testbrand');
    expect(mail.text).toContain('Hallo finn,');
    expect(mail.text).toContain('Der Link funktioniert einmal und 1 Stunde lang.');
  });
});

describe('password reset mail', () => {
  const reset = {
    kind: 'password_reset',
    username: 'finn',
    resetUrl: 'https://app.example.com/reset-password?token=abc_DEF-123',
    validForMinutes: 30,
  } as const;

  it('renders the link and its validity in English', () => {
    const mail = render(reset, 'en');
    expect(mail.subject).toBe('Reset your Testbrand password');
    expect(mail.html).toContain('href="https://app.example.com/reset-password?token=abc_DEF-123"');
    expect(mail.text).toContain(
      'Choose a new password: https://app.example.com/reset-password?token=abc_DEF-123',
    );
    expect(mail.text).toContain('The link works once and for 30 minutes.');
    expect(mail.text).toContain('Your password stays the same.');
  });

  it('renders the German mail', () => {
    const mail = render(reset, 'de');
    expect(mail.subject).toBe('Setze dein Testbrand-Passwort zurück');
    expect(mail.text).toContain('Hallo finn,');
    expect(mail.text).toContain('Der Link funktioniert einmal und 30 Minuten lang.');
  });
});

describe('password changed mail', () => {
  const changed = {
    kind: 'password_changed',
    username: 'finn',
    resetUrl: 'https://app.example.com/forgot-password',
  } as const;

  it('tells the owner and links to a new reset, in English and German', () => {
    const english = render(changed, 'en');
    expect(english.subject).toBe('Your Testbrand password was changed');
    expect(english.text).toContain(
      'Every device that was signed in with the old password is signed out.',
    );
    expect(english.text).toContain('Reset password: https://app.example.com/forgot-password');

    const german = render(changed, 'de');
    expect(german.subject).toBe('Dein Testbrand-Passwort wurde geändert');
    expect(german.text).toContain('Passwort zurücksetzen: https://app.example.com/forgot-password');
  });
});

describe('email change mails', () => {
  it('asks the current address to agree and names the new one', () => {
    const mail = render(
      {
        kind: 'email_change_old',
        username: 'finn',
        newEmail: 'new@example.org',
        confirmUrl: 'https://app.example.com/confirm-email-change?token=abc',
        validForHours: 24,
      },
      'en',
    );
    expect(mail.subject).toBe('Change the email address of your Testbrand account?');
    expect(mail.text).toContain('change its email address to new@example.org');
    expect(mail.text).toContain(
      'Confirm change: https://app.example.com/confirm-email-change?token=abc',
    );
    expect(mail.text).toContain('The link works once and for 24 hours.');
    expect(mail.text).toContain('because a Testbrand account uses this address');
  });

  it('asks the new address in German, with a footer that fits an address not yet in use', () => {
    const mail = render(
      {
        kind: 'email_change_new',
        username: 'finn',
        confirmUrl: 'https://app.example.com/confirm-email-change?token=xyz',
        validForHours: 24,
      },
      'de',
    );
    expect(mail.subject).toBe('Bestätige deine neue E-Mail-Adresse für Testbrand');
    expect(mail.text).toContain(
      'Neue Adresse bestätigen: https://app.example.com/confirm-email-change?token=xyz',
    );
    expect(mail.text).toContain(
      'weil jemand diese Adresse für ein Testbrand-Konto verwenden möchte',
    );
  });

  it('tells the owner of a taken address without naming the other account', () => {
    const mail = render(
      { kind: 'email_change_taken', signInUrl: 'https://app.example.com/login' },
      'en',
    );
    expect(mail.subject).toBe('Someone tried to use your address on Testbrand');
    expect(mail.text).toContain('Hello,');
    expect(mail.text).toContain('nothing has changed');
  });

  it('tells the previous address where the account went', () => {
    const mail = render(
      {
        kind: 'email_changed',
        username: 'finn',
        newEmail: 'new@example.org',
        signInUrl: 'https://app.example.com/login',
      },
      'en',
    );
    expect(mail.subject).toBe('The email address of your Testbrand account was changed');
    expect(mail.text).toContain('was changed to new@example.org');
    expect(mail.text).toContain('because a Testbrand account used this address until now');
  });

  it('confirms a deletion without naming an account, in both languages', () => {
    const content = {
      kind: 'account_deleted',
      signUpUrl: 'https://app.example.com/signup',
    } as const;
    const en = render(content, 'en');
    expect(en.subject).toBe('Your Testbrand account was deleted');
    expect(en.text).toContain('Hello,');
    expect(en.text).toContain('https://app.example.com/signup');
    expect(en.html).toContain('href="https://app.example.com/signup"');
    expect(en.text).toContain('because a Testbrand account used this address until now');
    const de = render(content, 'de');
    expect(de.subject).toBe('Dein Testbrand-Konto wurde gelöscht');
    expect(de.text).toContain('nie an jemand anderen vergeben');
  });

  it('tells the owner about a new API key, with the way to revoke it', () => {
    const mail = render(
      {
        kind: 'api_key_created',
        username: 'finn',
        manageUrl: 'https://app.example.com/account/api-keys',
      },
      'en',
    );
    expect(mail.subject).toBe('A new API key for your Testbrand account');
    expect(mail.text).toContain('Hi finn,');
    expect(mail.text).toContain('revoke the key right away');
    expect(mail.html).toContain('href="https://app.example.com/account/api-keys"');
    expect(
      render(
        {
          kind: 'api_key_created',
          username: 'finn',
          manageUrl: 'https://app.example.com/account/api-keys',
        },
        'de',
      ).subject,
    ).toBe('Ein neuer API-Key für dein Testbrand-Konto');
  });

  it('tells the owner that a link was blocked, why, and what is left to do', () => {
    const blocked = {
      kind: 'link_blocked',
      username: 'finn',
      shortLink: 'short.example/free-prize',
      reason: 'phishing',
      linkUrl: 'https://app.example.com/links/1',
    } as const;
    const mail = render(blocked, 'en');
    expect(mail.subject).toBe('Your short link short.example/free-prize was blocked');
    expect(mail.text).toContain('Reason: Phishing.');
    expect(mail.text).toContain('you can delete it');
    expect(mail.html).toContain('href="https://app.example.com/links/1"');
    const de = render({ ...blocked, reason: 'malware' }, 'de');
    expect(de.subject).toBe('Dein Kurzlink short.example/free-prize wurde gesperrt');
    expect(de.text).toContain('Grund: Schadsoftware.');
  });

  it('tells the owner that a block was lifted', () => {
    const unblocked = {
      kind: 'link_unblocked',
      username: 'finn',
      shortLink: 'short.example/free-prize',
      linkUrl: 'https://app.example.com/links/1',
    } as const;
    expect(render(unblocked, 'en').subject).toBe(
      'Your short link short.example/free-prize works again',
    );
    expect(render(unblocked, 'de').text).toContain('Sperre deines Kurzlinks');
  });

  it('tells the operators about a report with the link and the category only', () => {
    const mail = render(
      {
        kind: 'abuse_report',
        shortLink: 'short.example/free-prize',
        category: 'phishing',
        reportsUrl: 'https://app.example.com/admin/reports',
      },
      'en',
    );
    expect(mail.subject).toBe('New report about short.example/free-prize');
    expect(mail.text).toContain('Category: Phishing.');
    expect(mail.text).toContain('receives the abuse reports of Testbrand');
    expect(mail.html).toContain('href="https://app.example.com/admin/reports"');
  });
});
