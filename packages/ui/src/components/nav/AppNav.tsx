import { cx } from '../../internal/cx.ts';
import { PlainLink } from '../../internal/link.tsx';
import styles from './AppNav.module.css';

import type { LinkComponent } from '../../internal/link.tsx';
import type { ReactNode } from 'react';

export interface AppNavItem {
  readonly id: string;
  readonly href: string;
  readonly label: ReactNode;
  /** Optional number next to the label in the desktop strip, for example the link count. */
  readonly count?: ReactNode;
  /** The section of the current page, announced as "current page". */
  readonly current?: boolean;
}

interface NavBaseProps {
  /** Accessible name of the navigation landmark, for example "App". */
  readonly label: string;
  readonly items: readonly AppNavItem[];
  /** Router link to use instead of `<a>` (see `LinkComponent`). */
  readonly linkComponent?: LinkComponent;
  readonly className?: string;
}

export interface TicketNavProps extends NavBaseProps {
  /** Home link with the wordmark, rendered by the app. */
  readonly brand: ReactNode;
  /** Optional search field, for example inside a `<search>` element. */
  readonly search?: ReactNode;
  /** Optional account entry at the end of the strip. */
  readonly account?: ReactNode;
}

/**
 * Desktop navigation of the web app (from `lg`): a ticket stub strip in which the current
 * section is torn off as an inverted ticket (docs/design.md, Navigation). Below `lg` it is
 * hidden and `TabBar` takes over, so an app shell renders both.
 */
export function TicketNav({
  label,
  items,
  brand,
  search,
  account,
  linkComponent: Link = PlainLink,
  className,
}: TicketNavProps) {
  return (
    <nav aria-label={label} className={cx(styles.strip, className)}>
      <div className={styles.brand}>{brand}</div>
      <ul className={styles.stubs}>
        {items.map((item) => (
          <li key={item.id}>
            <Link
              href={item.href}
              className={styles.stub}
              aria-current={item.current === true ? 'page' : undefined}
            >
              {item.label}
              {item.count === undefined ? null : <span className={styles.count}>{item.count}</span>}
            </Link>
          </li>
        ))}
      </ul>
      {search === undefined ? null : <div className={styles.search}>{search}</div>}
      {account === undefined ? null : <div className={styles.account}>{account}</div>}
    </nav>
  );
}

export type TabBarProps = NavBaseProps;

/**
 * Phone and tablet navigation of the web app (below `lg`): a bar that stays at the bottom of
 * the screen while the page scrolls, within thumb reach. It is part of the page flow (sticky),
 * so place it after the content: at the end of the page it rests there and whatever follows,
 * such as a footer, sits below it. It moves toasts above itself. From `lg` it is hidden and
 * `TicketNav` takes over.
 */
export function TabBar({ label, items, linkComponent: Link = PlainLink, className }: TabBarProps) {
  return (
    <nav aria-label={label} className={cx(styles.tabBar, className)}>
      <ul className={styles.tabs}>
        {items.map((item) => (
          <li key={item.id}>
            <Link
              href={item.href}
              className={styles.tab}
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
