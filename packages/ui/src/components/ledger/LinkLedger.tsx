import { cx } from '../../internal/cx.ts';
import { PlainLink } from '../../internal/link.tsx';
import { Badge } from '../badge/Badge.tsx';
import { Sparkline } from '../chart/Sparkline.tsx';
import styles from './LinkLedger.module.css';

import type { LinkComponent } from '../../internal/link.tsx';
import type { BadgeStatus } from '../badge/Badge.tsx';
import type { ReactNode } from 'react';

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
  /** Router link to use instead of `<a>` (see `LinkComponent`). */
  readonly linkComponent?: LinkComponent;
  readonly className?: string;
}

/**
 * The list of links: a dense table where there is room for it, and one stacked entry per link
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
                  <Sparkline values={row.trend} tone={inactive ? 'muted' : 'accent'} />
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
    </div>
  );
  /* eslint-enable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role */
}
