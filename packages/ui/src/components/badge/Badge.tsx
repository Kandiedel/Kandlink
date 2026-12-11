import { cx } from '../../internal/cx.ts';
import styles from './Badge.module.css';

import type { ReactNode } from 'react';

export const badgeStatuses = ['active', 'expired', 'disabled', 'blocked', 'alias'] as const;
export type BadgeStatus = (typeof badgeStatuses)[number];

export interface BadgeProps {
  readonly status: BadgeStatus;
  /** The visible status text. Colour is never the only signal; each status also has a shape. */
  readonly children: ReactNode;
  readonly className?: string;
}

/** Link status badge (docs/design.md, Components and states). */
export function Badge({ status, children, className }: BadgeProps) {
  return (
    <span className={cx(styles.badge, styles[status], className)} data-status={status}>
      {children}
    </span>
  );
}
