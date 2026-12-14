import type { DeviceType } from './user-agent.ts';

/** One click as stored: nothing in it identifies a visitor. */
export interface NewClick {
  readonly linkId: string;
  readonly clickedAt: Date;
  readonly referrerHost: string | null;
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
