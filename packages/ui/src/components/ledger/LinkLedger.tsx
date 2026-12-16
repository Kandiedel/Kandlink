import { cx } from '../../internal/cx.ts';
import { PlainLink } from '../../internal/link.tsx';
import { Badge } from '../badge/Badge.tsx';
import { Sparkline } from '../chart/Sparkline.tsx';
import styles from './LinkLedger.module.css';

import type { LinkComponent } from '../../internal/link.tsx';
import type { BadgeStatus } from '../badge/Badge.tsx';
import type { MouseEvent, ReactNode } from 'react';

/** Statuses whose rows are shown muted, because the link does not redirect. */
const INACTIVE_STATUSES: readonly BadgeStatus[] = ['expired', 'disabled', 'blocked'];

export interface LedgerRow {
  readonly id: string;
  /** The short code, shown in monospace and linked to the link's detail view. */
  readonly code: string;
  /** Detail or selection URL of this link. */
  readonly href: string;
  /** Destination URL as display text. Long values are shortened visually, never in the DOM. */
  readonly target: string;
  /**
   * Optional title of the link. When set, it leads the cell and the destination moves to a
   * smaller second line, so rows with and without a title share one column.
   */
  readonly title?: string | null | undefined;
  /** Total clicks, already formatted for the user's locale. */
  readonly clicks: string;
  /** Click counts for the sparkline. The exact numbers are on the detail page. */
  readonly trend: readonly number[];
  /** Status badge next to the code. Leave it out for ordinary active links. */
  readonly status?: { readonly status: BadgeStatus; readonly label: ReactNode };
  /** The link shown in the ticket next to the ledger. */
  readonly selected?: boolean;
  /** Row actions, usually a menu button. */
  readonly actions?: ReactNode;
}

export interface LinkLedgerProps {
  /** Accessible caption of the table, for example "Your links". */
  readonly caption: string;
  readonly columns: {
    readonly code: string;
    readonly target: string;
    readonly trend: string;
    readonly clicks: string;
    readonly actions: string;
  };
  readonly rows: readonly LedgerRow[];
  /** Optional line below the rows inside the card, for example the page range and the paging. */
  readonly footer?: ReactNode;
  /**
   * The trend lines draw themselves when they appear. Rows that stay in the list when it is
   * sorted or filtered keep their elements, so they would not; a new value here draws all
   * the lines again, together with the rows that are new.
   */
  readonly animationKey?: string;
  /** Router link to use instead of `<a>` (see `LinkComponent`). */
  readonly linkComponent?: LinkComponent;
  readonly className?: string;
}

/** Properties set on the panel while it sits at the pointer; removed when it closes. */
const pointerPlacement = ['position-area', 'inset', 'margin', 'top', 'left'] as const;

/**
 * A right click anywhere on a row opens the row's actions menu at the pointer: the cursor is
 * at the top left corner of the menu, which opens to the right and down. The browser's
 * own menu is not shown. The place is set through the CSSOM (the CSP only blocks style
 * attributes in the markup) and given up again when the menu closes, so the menu button
 * still anchors it.
 */
function openRowMenu(event: MouseEvent<HTMLTableRowElement>) {
  if (event.target instanceof Element && event.target.closest('[popover]') !== null) {
    return;
  }
  const panel = event.currentTarget
    .querySelector<HTMLButtonElement>('button[popovertarget]')
    ?.popoverTargetElement?.closest<HTMLElement>('[popover]');
  if (panel === null || panel === undefined) {
    return;
  }
  event.preventDefault();
  const wasOpen = panel.matches(':popover-open');
  if (!wasOpen) {
    // A right click does not move the focus into the menu.
    panel.setAttribute('data-pointer-open', '');
    panel.showPopover();
  }
  const margin = 8;
  const { offsetWidth: width, offsetHeight: height } = panel;
  const { clientX, clientY } = event;
  // The top left corner is at the pointer. Near the right or the bottom edge of the window the
  // menu opens to the left or upwards instead, so it stays on screen.
  const left =
    clientX + width > window.innerWidth - margin ? Math.max(margin, clientX - width) : clientX;
  const top =
    clientY + height > window.innerHeight - margin ? Math.max(margin, clientY - height) : clientY;
  panel.style.setProperty('position-area', 'none');
  panel.style.setProperty('inset', 'auto');
  panel.style.setProperty('margin', '0');
  panel.style.setProperty('top', `${String(top)}px`);
  panel.style.setProperty('left', `${String(left)}px`);
  if (!wasOpen) {
    // The listener goes with the first opening; a second click moves the open menu only. The
    // first event is the opening itself.
    const release = () => {
      if (!panel.matches(':popover-open')) {
        for (const property of pointerPlacement) {
          panel.style.removeProperty(property);
        }
        panel.removeEventListener('toggle', release);
      }
    };
    panel.addEventListener('toggle', release);
  }
}

/**
 * The list of links, in a card with a thin outline: a dense table where there is room for it, and one stacked entry per link
 * with code and clicks first where there is not. The switch depends on the width of the
 * ledger itself (container query), so it also works next to the ticket panel.
 *
 * The explicit table roles keep the table semantics when CSS changes the display of its rows
 * for the stacked layout; some browsers drop them otherwise.
 */
export function LinkLedger({
  caption,
  columns,
  rows,
  footer,
  animationKey,
  linkComponent: Link = PlainLink,
  className,
}: LinkLedgerProps) {
  /* eslint-disable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role --
     The explicit table roles are intentional, see the component documentation above. */
  return (
    <div className={cx(styles.ledger, className)}>
      <table role="table" className={styles.table}>
        <caption className="visually-hidden">{caption}</caption>
        <thead role="rowgroup" className={styles.head}>
          <tr role="row">
            <th role="columnheader" scope="col">
              {columns.code}
            </th>
            <th role="columnheader" scope="col">
              {columns.target}
            </th>
            <th role="columnheader" scope="col">
              {columns.trend}
            </th>
            <th role="columnheader" scope="col" className={styles.numeric}>
              {columns.clicks}
            </th>
            <th role="columnheader" scope="col">
              <span className="visually-hidden">{columns.actions}</span>
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup" className={styles.body}>
          {rows.map((row) => {
            const inactive =
              row.status !== undefined && INACTIVE_STATUSES.includes(row.status.status);
            return (
              <tr
                key={row.id}
                role="row"
                className={styles.row}
                data-selected={row.selected === true || undefined}
                data-inactive={inactive || undefined}
                onContextMenu={openRowMenu}
              >
                <td role="cell" className={styles.code}>
                  <span className={styles.codeInner}>
                    <Link
                      href={row.href}
                      className={styles.codeLink}
                      aria-current={row.selected === true ? 'true' : undefined}
                    >
                      {row.code}
                    </Link>
                    {row.status === undefined ? null : (
                      <Badge status={row.status.status}>{row.status.label}</Badge>
                    )}
                  </span>
                </td>
                <td role="cell" className={styles.target}>
                  {row.title ? (
                    <>
                      <span className={styles.title}>{row.title}</span>
                      <span className={styles.url}>{row.target}</span>
                    </>
                  ) : (
                    row.target
                  )}
                </td>
                <td role="cell" className={styles.trend}>
                  <Sparkline
                    key={animationKey}
                    values={row.trend}
                    tone={inactive ? 'muted' : 'accent'}
                  />
                </td>
                <td role="cell" className={cx(styles.clicks, styles.numeric)}>
                  {row.clicks}
                </td>
                <td role="cell" className={styles.actions}>
                  {row.actions}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {footer === undefined ? null : <div className={styles.footer}>{footer}</div>}
    </div>
  );
  /* eslint-enable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role */
}
