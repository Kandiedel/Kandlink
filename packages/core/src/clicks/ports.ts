import type { DeviceType } from './user-agent.ts';

/** One click as stored: nothing in it identifies a visitor. */
export interface NewClick {
  readonly linkId: string;
  readonly clickedAt: Date;
  readonly referrerHost: string | null;
  /** ISO 3166-1 alpha-2 code, `null` without a GeoIP database or without a match. */
  readonly country: string | null;
  readonly deviceType: DeviceType;
  readonly browser: string | null;
  readonly os: string | null;
  /** 32 bytes, see `visitorHash`. */
  readonly visitorHash: Uint8Array;
}

export interface ClickWriter {
  /**
   * Stores the clicks in one statement and answers how many were stored. Clicks of links
   * deleted in the meantime are skipped.
   */
  insertMany(clicks: readonly NewClick[]): Promise<number>;
}

/**
 * The country of an IP address, looked up in memory; `null` when unknown. The address is
 * only passed in, never kept.
 */
export type CountryLookup = (clientAddress: string) => string | null;
