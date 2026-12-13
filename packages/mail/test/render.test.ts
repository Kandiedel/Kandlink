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
