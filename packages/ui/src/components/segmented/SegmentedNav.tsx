import { cx } from '../../internal/cx.ts';
import { PlainLink } from '../../internal/link.tsx';
import styles from './SegmentedNav.module.css';

import type { LinkComponent } from '../../internal/link.tsx';
import type { ReactNode } from 'react';

export interface SegmentedNavItem {
  /** Stable key, for example the time range value. */
  readonly id: string;
  readonly href: string;
  readonly label: ReactNode;
  /** Marks the item for the current page state, announced as "current". */
  readonly current?: boolean;
}

export interface SegmentedNavProps {
  /** Accessible name of the group, for example "Time range". */
  readonly label: string;
  readonly items: readonly SegmentedNavItem[];
  /** Router link to use instead of `<a>` (see `LinkComponent`). */
  readonly linkComponent?: LinkComponent;
  readonly className?: string;
}

/**
 * Segmented control made of links, for switches such as the time range of a chart. Each
 * option is a URL, so it works without JavaScript and the state can be shared or bookmarked.
 * Without a `linkComponent` each click is a full page load that scrolls to the top; pass a
 * router link that keeps the scroll position (see `LinkComponent`).
 */
export function SegmentedNav({
  label,
  items,
  linkComponent: Link = PlainLink,
  className,
}: SegmentedNavProps) {
  return (
    <nav aria-label={label} className={cx(styles.segmented, className)}>
      <ul className={styles.list}>
        {items.map((item) => (
          <li key={item.id}>
            <Link
              href={item.href}
              className={styles.item}
              aria-current={item.current === true ? 'page' : undefined}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
