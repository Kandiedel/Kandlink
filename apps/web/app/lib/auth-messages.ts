import type { AppMessageKey } from '@kandlink/i18n';

/**
 * Translation keys for the error codes of the account rules (`@kandlink/core`). The codes
 * travel from the action to the page; only this map turns them into text.
 */
export const signUpErrorMessages = {
  'email.invalid': 'auth.errors.email.invalid',
  'username.invalid': 'auth.errors.username.invalid',
  'username.reserved': 'auth.errors.username.reserved',
  'username.taken': 'auth.errors.username.taken',
  'password.tooShort': 'auth.errors.password.tooShort',
  'password.tooLong': 'auth.errors.password.tooLong',
  'password.breached': 'auth.errors.password.breached',
} as const satisfies Record<string, AppMessageKey>;

export type SignUpErrorCode = keyof typeof signUpErrorMessages;

export function isSignUpErrorCode(value: unknown): value is SignUpErrorCode {
  return typeof value === 'string' && Object.hasOwn(signUpErrorMessages, value);
}
