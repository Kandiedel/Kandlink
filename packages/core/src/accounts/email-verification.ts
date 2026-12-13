import { createSecretToken, digestSecretToken, isSecretToken } from './secret-tokens.ts';

import type { MailQueue } from '../mail/ports.ts';
import type { EmailVerificationMail } from '../mail/ports.ts';
import type { AccountUser, UserTokenRepository } from './ports.ts';
import type { Locale } from '@kandlink/i18n';

/**
 * Confirming the email address of an account. The link is created only when the mail is
 * sent (by the outbox worker), so the token never exists anywhere but in the mail; storage
 * keeps its SHA-256 digest. A token works once and expires after a day; a newer mail
 * replaces the links of older ones.
 */

export interface EmailVerificationPolicy {
  readonly tokenLifetimeMs: number;
}

export const defaultEmailVerificationPolicy: EmailVerificationPolicy = {
  tokenLifetimeMs: 24 * 60 * 60_000,
};

export interface EmailVerificationMailOptions {
  readonly tokens: Pick<UserTokenRepository, 'issue'>;
  /** The absolute address of the confirmation page for a token. */
  readonly verifyUrl: (token: string) => string;
  readonly policy?: EmailVerificationPolicy;
  readonly now?: () => Date;
}

/**
 * The outbox preparer for `email_verification` mails: issues the token and builds the link.
 * Returns `null` when the address has been confirmed in the meantime.
 */
export function createEmailVerificationMail({
  tokens,
  verifyUrl,
  policy = defaultEmailVerificationPolicy,
  now = () => new Date(),
}: EmailVerificationMailOptions) {
  return async (user: AccountUser, mailId: string): Promise<EmailVerificationMail | null> => {
    if (user.emailVerifiedAt !== null) {
      return null;
    }
    const { token, digest } = createSecretToken();
    const createdAt = now();
    await tokens.issue({
      userId: user.id,
      purpose: 'email_verification',
      tokenHash: digest,
      mailId,
      createdAt,
      expiresAt: new Date(createdAt.getTime() + policy.tokenLifetimeMs),
    });
    return {
      kind: 'email_verification',
      username: user.username,
      verifyUrl: verifyUrl(token),
      validForHours: Math.round(policy.tokenLifetimeMs / 3_600_000),
    };
  };
}

export type VerifyEmailResult =
  { readonly verified: true; readonly userId: string } | { readonly verified: false };

export interface EmailVerificationService {
  /**
   * Queues a new link for an unconfirmed address, in `locale`. Does nothing for confirmed
   * addresses. Mails over the per-recipient limit are dropped later, silently.
   */
  request(user: AccountUser, locale: Locale): Promise<void>;
  /** Unknown, used, replaced and expired tokens give the same result. */
  verify(token: string): Promise<VerifyEmailResult>;
  /**
   * Whether `verify` would accept the token now. Read-only, so opening the link (also by a
   * mail scanner) uses nothing up; like `verify`, it does not say why a token fails.
   */
  isOpen(token: string): Promise<boolean>;
}

export interface EmailVerificationServiceOptions {
  readonly tokens: Pick<UserTokenRepository, 'verifyEmail' | 'isEmailVerificationTokenOpen'>;
  readonly mail: MailQueue;
  readonly now?: () => Date;
}

export function createEmailVerificationService({
  tokens,
  mail,
  now = () => new Date(),
}: EmailVerificationServiceOptions): EmailVerificationService {
  return {
    async request(user, locale) {
      if (user.emailVerifiedAt === null) {
        await mail.enqueue({ kind: 'email_verification', userId: user.id, locale });
      }
    },

    async verify(token) {
      if (!isSecretToken(token)) {
        return { verified: false };
      }
      const userId = await tokens.verifyEmail(digestSecretToken(token), now());
      return userId === null ? { verified: false } : { verified: true, userId };
    },

    async isOpen(token) {
      return (
        isSecretToken(token) &&
        (await tokens.isEmailVerificationTokenOpen(digestSecretToken(token), now()))
      );
    },
  };
}
