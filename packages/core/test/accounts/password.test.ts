import { describe, expect, it } from 'vitest';

import {
  defaultArgon2Parameters,
  hashPassword,
  verifyDummyPassword,
  verifyPassword,
} from '../../src/index.ts';
import { fastArgon2 } from '../../src/accounts/testing.ts';

const password = 'correct horse battery staple';

describe('hashPassword', () => {
  it('produces an Argon2id PHC string with the OWASP parameters by default', async () => {
    const hash = await hashPassword(password);
    expect(hash).toMatch(
      /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/,
    );
    expect(defaultArgon2Parameters).toEqual({ memory: 19_456, passes: 2, parallelism: 1 });
  });

  it('salts every hash', async () => {
    expect(await hashPassword(password, fastArgon2)).not.toBe(
      await hashPassword(password, fastArgon2),
    );
  });
});

describe('verifyPassword', () => {
  it('accepts the right password and rejects others', async () => {
    const hash = await hashPassword(password, fastArgon2);
    expect(await verifyPassword(hash, password, fastArgon2)).toEqual({
      valid: true,
      needsRehash: false,
    });
    expect(await verifyPassword(hash, `${password}!`, fastArgon2)).toEqual({
      valid: false,
      needsRehash: false,
    });
  });

  it('treats differently composed Unicode as the same password', async () => {
    const composed = 'Bärenstark-Passwort';
    const decomposed = composed.normalize('NFD');
    expect(decomposed).not.toBe(composed);
    const hash = await hashPassword(composed, fastArgon2);
    expect((await verifyPassword(hash, decomposed, fastArgon2)).valid).toBe(true);
  });

  it('asks for a rehash when the parameters have changed', async () => {
    const hash = await hashPassword(password, fastArgon2);
    const stronger = { ...fastArgon2, passes: 2 };
    expect(await verifyPassword(hash, password, stronger)).toEqual({
      valid: true,
      needsRehash: true,
    });
  });

  it.each([
    '',
    '!',
    '$argon2i$v=19$m=1024,t=1,p=1$c2FsdHNhbHRzYWx0c2FsdA$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g',
    // Parameters far beyond the limits: a tampered row must not exhaust the server.
    '$argon2id$v=19$m=4194304,t=1,p=1$c2FsdHNhbHRzYWx0c2FsdA$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g',
    '$argon2id$v=16$m=1024,t=1,p=1$c2FsdHNhbHRzYWx0c2FsdA$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g',
  ])('never matches an unusable stored value (%j)', async (stored) => {
    expect(await verifyPassword(stored, password, fastArgon2)).toEqual({
      valid: false,
      needsRehash: false,
    });
  });
});

describe('verifyDummyPassword', () => {
  it('runs a full verification without a stored hash', async () => {
    await expect(verifyDummyPassword(password, fastArgon2)).resolves.toBeUndefined();
  });
});
