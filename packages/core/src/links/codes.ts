import { randomInt } from 'node:crypto';

import { reservedUsernames } from '../accounts/credentials.ts';

/**
 * Short codes. Generated codes are 7 random characters from an alphabet without the
 * look-alikes 0/O and 1/l/I, so a code read aloud or from paper is typed correctly; they
 * are case-sensitive. Custom aliases are lower case only, so "MyBank" and "mybank" cannot
 * be two different links. Both kinds share one namespace (one unique index).
 */

export const codeAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export const codeLength = 7;
const generatedCodePattern = /^[2-9A-HJ-NP-Za-km-z]{7}$/;

/** 3 to 50 characters: lower-case letters, digits and inner hyphens. */
export const aliasPattern = /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/;
export const aliasMinLength = 3;
export const aliasMaxLength = 50;

/**
 * Aliases that could pass for the service itself or collide with paths of the short
 * domain: the reserved usernames plus operational paths. Brand names come from the site
 * config and are added by the caller.
 */
export const reservedAliases: ReadonlySet<string> = new Set([
  ...reservedUsernames,
  'abuse-report',
  'favicon',
  'healthz',
  'livez',
  'readyz',
  'report',
  'robots',
  'sitemap',
  'well-known',
]);

/** Picks an index below `size`; replaceable in tests to force collisions. */
export type RandomIndex = (size: number) => number;

const secureRandomIndex: RandomIndex = (size) => randomInt(size);

/** A new random code. `crypto.randomInt` is uniform, so every character is equally likely. */
export function generateCode(randomIndex: RandomIndex = secureRandomIndex): string {
  let code = '';
  for (let position = 0; position < codeLength; position++) {
    code += codeAlphabet.charAt(randomIndex(codeAlphabet.length));
  }
  return code;
}

export function isGeneratedCode(value: string): boolean {
  return generatedCodePattern.test(value);
}

export type AliasError = 'alias.invalid' | 'alias.reserved' | 'alias.taken';

/** Checks the form of an alias (already trimmed and lower-cased by `normalizeAlias`). */
export function checkAlias(
  alias: string,
  extraReserved: ReadonlySet<string> = new Set(),
): Exclude<AliasError, 'alias.taken'> | undefined {
  if (!aliasPattern.test(alias) || alias.includes('--')) {
    return 'alias.invalid';
  }
  if (reservedAliases.has(alias) || extraReserved.has(alias)) {
    return 'alias.reserved';
  }
  return undefined;
}

export function normalizeAlias(alias: string): string {
  return alias.trim().toLowerCase();
}

/** Whether a value can be a short code at all, before asking storage. */
export function isShortCode(value: string): boolean {
  return isGeneratedCode(value) || aliasPattern.test(value);
}
