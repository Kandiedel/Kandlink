import { defaultLocale } from '@kandlink/i18n';

import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { isShortCode } from './codes.ts';

import type { AccountUser } from '../accounts/ports.ts';
import type { MailPreparers, MailQueue, QueuedAccountMail } from '../mail/ports.ts';
import type { Link, LinkBlockReason, LinkRepository } from './ports.ts';
import type { LinkCacheInvalidation } from './redirects.ts';

/**
 * Blocking links, for admins only. A blocked link leads nowhere, whatever its owner set, and
 * its owner can only delete it. Every block and unblock is recorded and told to the owner.
 */

export const moderationNoteMaxLength = 1000;

export type ModerationNoteError = 'note.tooLong';

/** A link as admins see it: with the account it belongs to. */
export interface ModeratedLink extends Link {
  readonly owner: { readonly id: string; readonly username: string };
}

export type LinkModerationAction = 'block' | 'unblock';

export interface LinkModerationEvent {
  readonly id: string;
  readonly action: LinkModerationAction;
  /** Only for `block`. */
  readonly reason: LinkBlockReason | null;
  /** Internal; never shown to the owner. */
  readonly note: string | null;
  /** `null` once the admin's account is gone. */
  readonly adminUsername: string | null;
  readonly createdAt: Date;
}

export interface LinkModerationChange {
  readonly linkId: string;
  readonly adminId: string;
  readonly note: string | null;
  readonly at: Date;
}

/** Storage for moderation; `@kandlink/db` implements it with PostgreSQL. */
export interface LinkModerationRepository {
  findByCode(code: string): Promise<ModeratedLink | null>;
  /** Newest first. */
  history(linkId: string): Promise<LinkModerationEvent[]>;
  /**
   * Blocks the link and records the event, both or neither. `unchanged` if it is blocked
   * already.
   */
  block(
    change: LinkModerationChange & { readonly reason: LinkBlockReason },
  ): Promise<ModerationResult>;
  /** The same for lifting a block; `unchanged` if it is not blocked. */
  unblock(change: LinkModerationChange): Promise<ModerationResult>;
}

export type ModerationResult = Link | 'notFound' | 'unchanged';

export interface LinkModerationDetails {
  readonly link: ModeratedLink;
  readonly history: readonly LinkModerationEvent[];
}

/** `ConflictError` reasons of the moderation service. */
export const moderationConflicts = {
  alreadyBlocked: 'link_already_blocked',
  notBlocked: 'link_not_blocked',
} as const;

export interface LinkModerationService {
  /**
   * The link with this code, its owner and its history. Throws `ForbiddenError` for
   * anyone but an admin, `NotFoundError` for an unknown code.
   */
  find(admin: AccountUser, code: string): Promise<LinkModerationDetails>;
  /**
   * Throws `NotFoundError` for an unknown link, `ConflictError` (`alreadyBlocked`) for a
   * blocked one and `ValidationError` with `note.tooLong` for a long note.
   */
  block(
    admin: AccountUser,
    linkId: string,
    input: { readonly reason: LinkBlockReason; readonly note: string },
  ): Promise<Link>;
  /** Like `block`; `ConflictError` (`notBlocked`) for a link that is not blocked. */
  unblock(admin: AccountUser, linkId: string, input: { readonly note: string }): Promise<Link>;
}

export interface LinkModerationServiceOptions {
  readonly moderation: LinkModerationRepository;
  readonly mail: MailQueue;
  /** Every block and unblock drops the cached redirect at once. */
  readonly cache?: LinkCacheInvalidation;
  readonly onCacheError?: (error: unknown) => void;
  readonly now?: () => Date;
}

function requireAdmin(user: AccountUser): void {
  if (user.role !== 'admin') {
    throw new ForbiddenError();
  }
}

function normalizeNote(note: string): string | null {
  const trimmed = note.trim();
  // eslint-disable-next-line @typescript-eslint/no-misused-spread -- code points are what a reader counts
  if ([...trimmed].length > moderationNoteMaxLength) {
    throw new ValidationError({ note: ['note.tooLong'] satisfies ModerationNoteError[] });
  }
  return trimmed === '' ? null : trimmed;
}

export function createLinkModerationService({
  moderation,
  mail,
  cache,
  onCacheError = () => undefined,
  now = () => new Date(),
}: LinkModerationServiceOptions): LinkModerationService {
  async function changed(
    result: ModerationResult,
    kind: 'link_blocked' | 'link_unblocked',
  ): Promise<Link> {
    if (result === 'notFound') {
      throw new NotFoundError('link');
    }
    if (result === 'unchanged') {
      throw new ConflictError(
        kind === 'link_blocked'
          ? moderationConflicts.alreadyBlocked
          : moderationConflicts.notBlocked,
      );
    }
    const link = result;
    try {
      await cache?.invalidate(link.code);
    } catch (error) {
      onCacheError(error);
    }
    // The owner's language is not stored, so the mail is in the default language.
    await mail.enqueue({ kind, userId: link.userId, locale: defaultLocale, linkId: link.id });
    return link;
  }

  return {
    async find(admin, code) {
      requireAdmin(admin);
      const link = isShortCode(code) ? await moderation.findByCode(code) : null;
      if (link === null) {
        throw new NotFoundError('link');
      }
      return { link, history: await moderation.history(link.id) };
    },

    async block(admin, linkId, { reason, note }) {
      requireAdmin(admin);
      const result = await moderation.block({
        linkId,
        adminId: admin.id,
        reason,
        note: normalizeNote(note),
        at: now(),
      });
      return changed(result, 'link_blocked');
    },

    async unblock(admin, linkId, { note }) {
      requireAdmin(admin);
      const result = await moderation.unblock({
        linkId,
        adminId: admin.id,
        note: normalizeNote(note),
        at: now(),
      });
      return changed(result, 'link_unblocked');
    },
  };
}

export interface LinkModerationMailsOptions {
  readonly links: Pick<LinkRepository, 'findOwned'>;
  /** The short link as people read it, e.g. `short.example/abc1234`. */
  readonly shortLinkText: (code: string) => string;
  /** The link's page in the dashboard. */
  readonly linkUrl: (linkId: string) => string;
}

/**
 * The mails about a block. They read the link when they are sent: a mail whose link is gone,
 * or whose block was lifted (or set again) in the meantime, is no longer needed.
 */
export function createLinkModerationMails({
  links,
  shortLinkText,
  linkUrl,
}: LinkModerationMailsOptions): Pick<MailPreparers, 'link_blocked' | 'link_unblocked'> {
  async function linkOf(user: AccountUser, mail: QueuedAccountMail): Promise<Link | null> {
    return mail.linkId === undefined ? null : links.findOwned(user.id, mail.linkId);
  }

  return {
    async link_blocked(user, _mailId, mail) {
      const link = await linkOf(user, mail);
      const reason = link?.blockReason ?? null;
      if (link === null || reason === null) {
        return null;
      }
      return {
        kind: 'link_blocked',
        username: user.username,
        shortLink: shortLinkText(link.code),
        reason,
        linkUrl: linkUrl(link.id),
      };
    },
    async link_unblocked(user, _mailId, mail) {
      const link = await linkOf(user, mail);
      // Gone, or blocked again: nothing to tell.
      if (link === null) {
        return null;
      }
      if (link.blockedAt !== null) {
        return null;
      }
      return {
        kind: 'link_unblocked',
        username: user.username,
        shortLink: shortLinkText(link.code),
        linkUrl: linkUrl(link.id),
      };
    },
  };
}
