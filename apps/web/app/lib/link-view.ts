import type { LinkState } from '@kandlink/core';

/** What a page shows of a link. Dates as ISO strings, formatted in the browser's zone. */
export interface LinkView {
  readonly id: string;
  readonly code: string;
  readonly isAlias: boolean;
  readonly targetUrl: string;
  readonly title: string | null;
  readonly state: LinkState;
  readonly expiresAt: string | null;
  readonly createdAt: string;
  /** The complete short link, for `href`. */
  readonly shortUrl: string;
  /** The short link without its scheme, as people read and type it. */
  readonly shortText: string;
}
