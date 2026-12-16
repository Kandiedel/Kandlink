import type { OwnedLinkPageQuery, StoredLinkPage } from './listing.ts';

/**
 * What the link services need from storage. `@kandlink/db` implements this with
 * PostgreSQL; unit tests use the in-memory version from `@kandlink/core/testing`.
 */

export type LinkStatus = 'active' | 'disabled';

/** Why an admin blocked a link; its owner is told. */
export const linkBlockReasons = ['phishing', 'malware', 'spam', 'illegal', 'other'] as const;
export type LinkBlockReason = (typeof linkBlockReasons)[number];

export interface Link {
  readonly id: string;
  readonly userId: string;
  /** A generated code or a custom alias; unique across both. */
  readonly code: string;
  readonly isAlias: boolean;
  readonly targetUrl: string;
  readonly title: string | null;
  /** Set by the owner. Whether the link has expired follows from `expiresAt`. */
  readonly status: LinkStatus;
  readonly expiresAt: Date | null;
  /** Set by an admin; a blocked link leads nowhere and its owner can only delete it. */
  readonly blockedAt: Date | null;
  /** Set exactly when `blockedAt` is. */
  readonly blockReason: LinkBlockReason | null;
  /**
   * Whether the target's domain is on the blocklist (configured or listed by an admin). Such
   * a link leads nowhere and its owner can only delete it, like a blocked one, until the
   * domain is taken off the list. Worked out on every read, never stored.
   */
  readonly targetBlocked: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface NewLink {
  readonly userId: string;
  readonly code: string;
  readonly isAlias: boolean;
  readonly targetUrl: string;
  readonly title: string | null;
  readonly expiresAt: Date | null;
  /** Missing: the link starts active. */
  readonly status?: LinkStatus;
}

/** The fields an owner can change; missing fields stay as they are. */
export interface LinkChanges {
  readonly targetUrl?: string;
  readonly title?: string | null;
  readonly status?: LinkStatus;
  readonly expiresAt?: Date | null;
}

export type CreateLinkResult =
  { readonly created: true; readonly link: Link } | { readonly created: false };

/**
 * Every method except `create` is scoped to an owner: a link of another user is reported
 * exactly like a link that does not exist, so its ID cannot be probed.
 */
export interface LinkRepository {
  /**
   * Inserts the link unless its code is taken, now or ever before (codes of deleted links
   * are retired for good). Reports a taken code as `created: false` instead of throwing.
   */
  create(link: NewLink): Promise<CreateLinkResult>;
  findOwned(userId: string, id: string): Promise<Link | null>;
  /** One page of the owner's links that match search and filter, with their clicks. */
  pageOwned(userId: string, query: OwnedLinkPageQuery): Promise<StoredLinkPage>;
  /** `null` also for a blocked link: only admins change those (see `LinkModerationRepository`). */
  updateOwned(userId: string, id: string, changes: LinkChanges): Promise<Link | null>;
  /** Deletes the link and its clicks and retires its code. `false` if there was none. */
  deleteOwned(userId: string, id: string): Promise<boolean>;
}
