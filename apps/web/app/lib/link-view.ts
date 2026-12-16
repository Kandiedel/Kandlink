import type { LinkBlockReason, LinkState } from '@kandlink/core';

/** What a page shows of a link. Dates as ISO strings, formatted in the browser's zone. */
export interface LinkView {
  readonly id: string;
  readonly code: string;
  readonly isAlias: boolean;
  readonly targetUrl: string;
  readonly title: string | null;
  readonly state: LinkState;
  /** Why an admin blocked the link; `null` unless it is blocked. */
  readonly blockReason: LinkBlockReason | null;
  /** Whether the domain of the target is on the blocklist; the link is blocked then, too. */
  readonly targetBlocked: boolean;
  readonly expiresAt: string | null;
  readonly createdAt: string;
  /** The complete short link, for `href`. */
  readonly shortUrl: string;
  /** The short link without its scheme, as people read and type it. */
  readonly shortText: string;
}

/** An address as the lists show it: without the scheme, which says nothing new in a link list. */
export function displayAddress(url: string): string {
  return url.replace(/^https?:\/\//i, '');
}
