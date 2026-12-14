import type { OwnedLinkPageQuery, StoredLinkPage } from './listing.ts';

/**
 * What the link services need from storage. `@kandlink/db` implements this with
 * PostgreSQL; unit tests use the in-memory version from `@kandlink/core/testing`.
 */

export type LinkStatus = 'active' | 'disabled';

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
  updateOwned(userId: string, id: string, changes: LinkChanges): Promise<Link | null>;
  /** Deletes the link and its clicks and retires its code. `false` if there was none. */
  deleteOwned(userId: string, id: string): Promise<boolean>;
}
