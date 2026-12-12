import { describe, expect, it } from 'vitest';

import {
  checkEmail,
  checkPasswordLength,
  checkUsername,
  normalizeEmail,
  normalizeUsername,
  parseLoginIdentifier,
} from '../../src/index.ts';

describe('email', () => {
  it('trims and otherwise keeps the address as entered', () => {
    expect(normalizeEmail('  Finn@Example.com ')).toBe('Finn@Example.com');
  });

  it.each(['finn@example.com', 'a.b+tag@sub.example.co'])('accepts %s', (email) => {
    expect(checkEmail(email)).toBeUndefined();
  });

  it.each(['', 'finn', 'finn@', '@example.com', `${'a'.repeat(250)}@example.com`])(
    'rejects %j',
    (email) => {
      expect(checkEmail(email)).toBe('email.invalid');
    },
  );
});

describe('username', () => {
  it('is case-insensitive', () => {
    expect(normalizeUsername(' Finn_T ')).toBe('finn_t');
  });

  it.each(['abc', 'finn_t', 'a-b-c', 'x'.repeat(30)])('accepts %s', (name) => {
    expect(checkUsername(name)).toBeUndefined();
  });

  it.each(['ab', 'x'.repeat(31), 'finn t', 'finn.t', 'fïnn', 'Finn'])('rejects %j', (name) => {
    expect(checkUsername(name)).toBe('username.invalid');
  });

  it('blocks reserved names and the brand names passed in', () => {
    expect(checkUsername('admin')).toBe('username.reserved');
    expect(checkUsername('api')).toBe('username.reserved');
    expect(checkUsername('testbrand')).toBeUndefined();
    expect(checkUsername('testbrand', new Set(['testbrand']))).toBe('username.reserved');
  });
});

describe('password length', () => {
  it('needs 12 to 256 characters, counted after normalization', () => {
    expect(checkPasswordLength('a'.repeat(11))).toBe('password.tooShort');
    expect(checkPasswordLength('a'.repeat(12))).toBeUndefined();
    expect(checkPasswordLength('a'.repeat(256))).toBeUndefined();
    expect(checkPasswordLength('a'.repeat(257))).toBe('password.tooLong');
    // 12 decomposed umlauts are 24 code points before normalization, 12 after.
    expect(checkPasswordLength('ä'.normalize('NFD').repeat(11))).toBe('password.tooShort');
  });

  it('has no composition rules', () => {
    expect(checkPasswordLength('all lower case words')).toBeUndefined();
  });
});

describe('parseLoginIdentifier', () => {
  it('tells email addresses and usernames apart', () => {
    expect(parseLoginIdentifier(' Finn@Example.com ')).toEqual({ email: 'Finn@Example.com' });
    expect(parseLoginIdentifier(' Finn ')).toEqual({ username: 'finn' });
  });
});
