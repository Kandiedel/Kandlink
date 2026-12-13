import { createHash, randomBytes } from 'node:crypto';

/**
 * Random 256-bit tokens for sessions and email links. The token goes to the visitor (cookie
 * or link) and nowhere else; storage keeps only its SHA-256 digest, so a database leak does
 * not hand out usable tokens. A fast hash is enough: the token has full entropy and cannot
 * be guessed, unlike a password.
 */

const tokenBytes = 32;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export interface SecretToken {
  /** base64url, 43 characters. */
  readonly token: string;
  readonly digest: Buffer;
}

export function createSecretToken(): SecretToken {
  const token = randomBytes(tokenBytes).toString('base64url');
  return { token, digest: digestSecretToken(token) };
}

/** Cheap shape check before hashing and asking the database. */
export function isSecretToken(value: string): boolean {
  return tokenPattern.test(value);
}

export function digestSecretToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}
