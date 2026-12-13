import { ValidationError } from '../errors.ts';
import { checkEmail, checkPasswordLength, normalizeEmail } from './credentials.ts';
import { defaultArgon2Parameters, hashPassword } from './password.ts';
import { createSecretToken, digestSecretToken, isSecretToken } from './secret-tokens.ts';

import type { MailQueue, PasswordResetMail } from '../mail/ports.ts';
import type { BreachedPasswordCheck } from './breached-passwords.ts';
import type { PasswordError } from './credentials.ts';
import type { Argon2Parameters } from './password.ts';
import type { AccountUser, UserRepository, UserTokenRepository } from './ports.ts';
import type { Locale } from '@kandlink/i18n';

/**
 * Resetting a forgotten password with a link sent by mail. Like the confirmation link, the
 * token is created only when the mail is sent, and storage keeps its SHA-256 digest. A
 * token works once and for half an hour; a newer mail replaces the links of older ones.
 * A reset ends every session of the account and confirms its address, because the link
 * could only be used from that inbox.
 */

export interface PasswordResetPolicy {
  readonly tokenLifetimeMs: number;
}

export const defaultPasswordResetPolicy: PasswordResetPolicy = {
  tokenLifetimeMs: 30 * 60_000,
};

/** The lifetime of a link in whole minutes, as the pages and the mail state it. */
export function passwordResetMinutes(policy: PasswordResetPolicy): number {
  return Math.round(policy.tokenLifetimeMs / 60_000);
}

export interface PasswordResetMailOptions {
  readonly tokens: Pick<UserTokenRepository, 'issue'>;
  /** The absolute address of the page that sets a new password with a token. */
  readonly resetUrl: (token: string) => string;
  readonly policy?: PasswordResetPolicy;
  readonly now?: () => Date;
}

/** The outbox preparer for `password_reset` mails: issues the token and builds the link. */
export function createPasswordResetMail({
  tokens,
  resetUrl,
  policy = defaultPasswordResetPolicy,
  now = () => new Date(),
}: PasswordResetMailOptions) {
  return async (user: AccountUser, mailId: string): Promise<PasswordResetMail> => {
    const { token, digest } = createSecretToken();
    const createdAt = now();
    await tokens.issue({
      userId: user.id,
      purpose: 'password_reset',
      tokenHash: digest,
      mailId,
      createdAt,
      expiresAt: new Date(createdAt.getTime() + policy.tokenLifetimeMs),
    });
    return {
      kind: 'password_reset',
      username: user.username,
      resetUrl: resetUrl(token),
      validForMinutes: passwordResetMinutes(policy),
    };
  };
}

export interface ResetPasswordInput {
  readonly token: string;
  readonly password: string;
  /** Language of the notice that the password was changed. */
  readonly locale: Locale;
}

export type ResetPasswordResult =
  { readonly reset: true; readonly userId: string } | { readonly reset: false };

export type ResetPasswordFieldErrors = Partial<{ password: readonly PasswordError[] }>;

export interface PasswordResetService {
  /**
   * Queues a link if the address belongs to an account, in `locale`; does nothing
   * otherwise. Callers answer both cases the same way, so the form does not reveal who has
   * an account. Mails over the per-recipient limit are dropped later, silently.
   */
  request(email: string, locale: Locale): Promise<void>;
  /**
   * Whether `reset` would accept the token now. Read-only, so opening the link (also by a
   * mail scanner) uses nothing up; it does not say why a token fails.
   */
  isOpen(token: string): Promise<boolean>;
  /**
   * Sets the new password, ends all sessions of the account, confirms its address and
   * queues a notice to its owner. Unknown, used, replaced and expired tokens give the same
   * result. Throws `ValidationError` with `ResetPasswordFieldErrors` for a password that
   * breaks the rules; the token stays usable then.
   */
  reset(input: ResetPasswordInput): Promise<ResetPasswordResult>;
}

export interface PasswordResetServiceOptions {
  readonly users: Pick<UserRepository, 'findByEmail'>;
  readonly tokens: Pick<UserTokenRepository, 'isTokenOpen' | 'resetPassword'>;
  readonly breachedPasswords: BreachedPasswordCheck;
  readonly mail: MailQueue;
  readonly argon2Parameters?: Argon2Parameters;
  readonly now?: () => Date;
}

export function createPasswordResetService({
  users,
  tokens,
  breachedPasswords,
  mail,
  argon2Parameters = defaultArgon2Parameters,
  now = () => new Date(),
}: PasswordResetServiceOptions): PasswordResetService {
  const isOpen = async (token: string) =>
    isSecretToken(token) &&
    (await tokens.isTokenOpen(digestSecretToken(token), 'password_reset', now()));

  return {
    async request(email, locale) {
      const normalized = normalizeEmail(email);
      // An address that no account can have is not looked up.
      if (checkEmail(normalized) !== undefined) {
        return;
      }
      const user = await users.findByEmail(normalized);
      if (user !== null) {
        await mail.enqueue({ kind: 'password_reset', userId: user.id, locale });
      }
    },

    isOpen,

    async reset({ token, password, locale }) {
      // A dead link fails before the password is checked or hashed: nobody waits for the
      // breach check, and nobody can make the server hash without a valid link.
      if (!(await isOpen(token))) {
        return { reset: false };
      }
      const lengthError = checkPasswordLength(password);
      if (lengthError !== undefined) {
        throw new ValidationError({ password: [lengthError] });
      }
      if (await breachedPasswords.isBreached(password)) {
        throw new ValidationError({ password: ['password.breached'] });
      }
      const passwordHash = await hashPassword(password, argon2Parameters);
      // Checked again here: the token may have been used since `isOpen`.
      const userId = await tokens.resetPassword(digestSecretToken(token), passwordHash, now());
      if (userId === null) {
        return { reset: false };
      }
      await mail.enqueue({ kind: 'password_changed', userId, locale });
      return { reset: true, userId };
    },
  };
}
