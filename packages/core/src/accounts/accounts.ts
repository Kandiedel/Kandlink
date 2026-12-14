import { ValidationError } from '../errors.ts';
import {
  checkEmail,
  checkPasswordLength,
  checkUsername,
  normalizeEmail,
  normalizeUsername,
  parseLoginIdentifier,
} from './credentials.ts';
import {
  defaultArgon2Parameters,
  hashPassword,
  verifyDummyPassword,
  verifyPassword,
} from './password.ts';

import type { MailQueue } from '../mail/ports.ts';
import type { BreachedPasswordCheck } from './breached-passwords.ts';
import type { EmailError, PasswordError, UsernameError } from './credentials.ts';
import type { Argon2Parameters } from './password.ts';
import type { AccountUser, StoredUser, UserRepository } from './ports.ts';
import type { Locale } from '@kandlink/i18n';

export interface SignUpInput {
  readonly email: string;
  readonly username: string;
  readonly password: string;
  /** Language of the mails that sign-up sends. */
  readonly locale: Locale;
}

/**
 * Both outcomes must look identical to the visitor ("check your inbox"), so that sign-up
 * does not reveal which addresses have accounts. Only the queued mail differs: a new
 * account gets the link that confirms its address, the owner of an existing address gets a
 * notice instead.
 */
export type SignUpResult =
  | { readonly outcome: 'created'; readonly user: AccountUser }
  | { readonly outcome: 'emailTaken'; readonly email: string };

export type SignUpFieldErrors = Partial<{
  email: readonly EmailError[];
  username: readonly UsernameError[];
  password: readonly PasswordError[];
}>;

export interface SignInInput {
  /** Email address or username. */
  readonly identifier: string;
  readonly password: string;
}

export type SignInResult =
  { readonly ok: true; readonly user: AccountUser } | { readonly ok: false };

export interface ChangePasswordInput {
  readonly currentPassword: string;
  readonly newPassword: string;
  /** Language of the notice mail. */
  readonly locale: Locale;
}

/** The current password is checked first; the new one only once the current one is right. */
export type ChangePasswordFieldErrors = Partial<{
  currentPassword: readonly 'password.incorrect'[];
  newPassword: readonly PasswordError[];
}>;

export type ChangeUsernameFieldErrors = Partial<{ username: readonly UsernameError[] }>;

export interface AccountServiceOptions {
  readonly users: UserRepository;
  readonly breachedPasswords: BreachedPasswordCheck;
  readonly mail: MailQueue;
  /** Additional reserved usernames, e.g. the brand names from the site config. */
  readonly extraReservedUsernames?: ReadonlySet<string>;
  readonly argon2Parameters?: Argon2Parameters;
}

export interface AccountService {
  /** Throws `ValidationError` with `SignUpFieldErrors` for invalid input. */
  signUp(input: SignUpInput): Promise<SignUpResult>;
  /** Never says why it failed: unknown account and wrong password are the same result. */
  signIn(input: SignInInput): Promise<SignInResult>;
  /**
   * Replaces the password of a signed-in user and ends all of their sessions, the current
   * one included (the caller starts a new one), then sends a notice to the address. Throws
   * `ValidationError` with `ChangePasswordFieldErrors`.
   */
  changePassword(user: AccountUser, input: ChangePasswordInput): Promise<void>;
  /**
   * Gives the account a new username under the rules of sign-up; the old one is free for
   * others right away. Returns the normalized name. Throws `ValidationError` with
   * `ChangeUsernameFieldErrors`.
   */
  changeUsername(user: AccountUser, username: string): Promise<string>;
}

/** Longer identifiers cannot belong to an account; checking them would only waste time. */
const identifierMaxLength = 254;

export function createAccountService({
  users,
  breachedPasswords,
  mail,
  extraReservedUsernames = new Set(),
  argon2Parameters = defaultArgon2Parameters,
}: AccountServiceOptions): AccountService {
  return {
    async signUp(input) {
      const email = normalizeEmail(input.email);
      const username = normalizeUsername(input.username);
      const errors = collectSignUpErrors(email, username, input.password, extraReservedUsernames);
      if (errors.password === undefined && (await breachedPasswords.isBreached(input.password))) {
        errors.password = ['password.breached'];
      }
      if (hasErrors(errors)) {
        throw new ValidationError(errors);
      }
      // The name is visible to the person choosing it anyway; checking it first avoids
      // hashing for a form that will be shown again.
      if ((await users.findByUsername(username)) !== null) {
        throw new ValidationError({ username: ['username.taken'] });
      }
      // Hashed before the insert in every case, so a taken address costs the same time.
      const passwordHash = await hashPassword(input.password, argon2Parameters);
      const result = await users.create({ email, username, passwordHash });
      if (result.created) {
        await mail.enqueue({
          kind: 'email_verification',
          userId: result.user.id,
          locale: input.locale,
        });
        return { outcome: 'created', user: result.user };
      }
      if (result.conflict === 'username') {
        throw new ValidationError({ username: ['username.taken'] });
      }
      // The owner learns about the attempt and how to sign in. The address may have been
      // deleted in the meantime; then there is nobody to tell.
      const owner = await users.findByEmail(email);
      if (owner !== null) {
        await mail.enqueue({ kind: 'account_exists', userId: owner.id, locale: input.locale });
      }
      return { outcome: 'emailTaken', email };
    },

    async signIn({ identifier, password }) {
      const user = await findUser(users, identifier);
      if (user === null) {
        await verifyDummyPassword(password, argon2Parameters);
        return { ok: false };
      }
      const verification = await verifyPassword(user.passwordHash, password, argon2Parameters);
      if (!verification.valid) {
        return { ok: false };
      }
      if (verification.needsRehash) {
        await users.updatePasswordHash(user.id, await hashPassword(password, argon2Parameters));
      }
      return { ok: true, user: withoutPasswordHash(user) };
    },

    async changePassword(account, { currentPassword, newPassword, locale }) {
      const user = await users.findStoredById(account.id);
      if (user === null) {
        throw new ValidationError({ currentPassword: ['password.incorrect'] });
      }
      const current = await verifyPassword(user.passwordHash, currentPassword, argon2Parameters);
      if (!current.valid) {
        throw new ValidationError({ currentPassword: ['password.incorrect'] });
      }
      const lengthError = checkPasswordLength(newPassword);
      if (lengthError !== undefined) {
        throw new ValidationError({ newPassword: [lengthError] });
      }
      if (await breachedPasswords.isBreached(newPassword)) {
        throw new ValidationError({ newPassword: ['password.breached'] });
      }
      await users.replacePassword(user.id, await hashPassword(newPassword, argon2Parameters));
      await mail.enqueue({ kind: 'password_changed', userId: user.id, locale });
    },

    async changeUsername(user, input) {
      const username = normalizeUsername(input);
      const error = checkUsername(username, extraReservedUsernames);
      if (error !== undefined) {
        throw new ValidationError({ username: [error] });
      }
      if (username === user.username) {
        return username;
      }
      if (!(await users.changeUsername(user.id, username))) {
        throw new ValidationError({ username: ['username.taken'] });
      }
      return username;
    },
  };
}

function collectSignUpErrors(
  email: string,
  username: string,
  password: string,
  extraReservedUsernames: ReadonlySet<string>,
): SignUpFieldErrors {
  const errors: SignUpFieldErrors = {};
  const emailError = checkEmail(email);
  if (emailError !== undefined) {
    errors.email = [emailError];
  }
  const usernameError = checkUsername(username, extraReservedUsernames);
  if (usernameError !== undefined) {
    errors.username = [usernameError];
  }
  const passwordError = checkPasswordLength(password);
  if (passwordError !== undefined) {
    errors.password = [passwordError];
  }
  return errors;
}

function hasErrors(errors: SignUpFieldErrors): boolean {
  return Object.values(errors).some((list) => list.length > 0);
}

function findUser(users: UserRepository, identifier: string): Promise<StoredUser | null> {
  if (identifier.length > identifierMaxLength) {
    return Promise.resolve(null);
  }
  const parsed = parseLoginIdentifier(identifier);
  return 'email' in parsed
    ? users.findByEmail(parsed.email)
    : users.findByUsername(parsed.username);
}

function withoutPasswordHash(user: StoredUser): AccountUser {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    role: user.role,
    emailVerifiedAt: user.emailVerifiedAt,
  };
}
