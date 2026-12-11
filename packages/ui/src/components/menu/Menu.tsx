import { useId } from 'react';

import { cx } from '../../internal/cx.ts';
import { PlainLink } from '../../internal/link.tsx';
import styles from './Menu.module.css';

import type { LinkComponent, LinkProps } from '../../internal/link.tsx';
import type {
  ButtonHTMLAttributes,
  CSSProperties,
  KeyboardEvent,
  MouseEvent,
  ReactNode,
} from 'react';

export interface MenuProps {
  /** Accessible name of the trigger, for example "Actions for k7xQp2m". */
  readonly label: string;
  /** Visible content of the trigger. Defaults to a horizontal ellipsis. */
  readonly trigger?: ReactNode;
  /** `MenuItem` and `MenuLinkItem` elements. */
  readonly children: ReactNode;
  readonly className?: string;
}

/** Turns a React id into a valid CSS dashed identifier for anchor positioning. */
function anchorNameFor(id: string): string {
  return `--menu-${id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

const ITEM_SELECTOR = '[data-menu-item]:not(:disabled)';

/** Arrow keys, Home and End move between the items; Tab still works as everywhere else. */
function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>(ITEM_SELECTOR)];
  if (items.length === 0) {
    return;
  }
  const index = items.findIndex((item) => item === document.activeElement);
  const last = items.length - 1;
  const next: Partial<Record<string, number>> = {
    ArrowDown: index === -1 || index === last ? 0 : index + 1,
    ArrowUp: index <= 0 ? last : index - 1,
    Home: 0,
    End: last,
  };
  const target = next[event.key];
  if (target !== undefined) {
    event.preventDefault();
    items[target]?.focus();
  }
}

/**
 * Row actions in a popover (native Popover API): opens and closes without JavaScript, closes
 * on Escape and on a click outside, and sits next to its trigger with CSS anchor positioning.
 *
 * It is a disclosure with a list of buttons and links, not an ARIA `menu`: every item is
 * reachable with Tab, which also works before or without JavaScript. Arrow keys are an
 * addition on top.
 */
export function Menu({ label, trigger = '⋯', children, className }: MenuProps) {
  const id = useId();
  const anchorName = anchorNameFor(id);
  const triggerStyle: CSSProperties = { anchorName };
  const panelStyle: CSSProperties = { positionAnchor: anchorName };

  return (
    <div className={cx(styles.menu, className)}>
      <button
        type="button"
        className={styles.trigger}
        aria-label={label}
        popoverTarget={id}
        style={triggerStyle}
      >
        <span aria-hidden="true">{trigger}</span>
      </button>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Arrow keys
          are delegated from the focusable items inside the panel. */}
      <div
        id={id}
        popover="auto"
        className={styles.panel}
        style={panelStyle}
        aria-label={label}
        role="group"
        onKeyDown={handleKeyDown}
        onToggle={(event) => {
          if (event.newState === 'open') {
            event.currentTarget.querySelector<HTMLElement>(ITEM_SELECTOR)?.focus();
          }
        }}
      >
        <ul className={styles.list}>{children}</ul>
      </div>
    </div>
  );
}

interface ItemExtras {
  /** Keyboard shortcut shown as a hint, for example "c". Also set as `aria-keyshortcuts`. */
  readonly shortcut?: string;
  /** `destructive` items use the error colour and get a separator above them. */
  readonly tone?: 'default' | 'destructive';
}

/** Closes the popover the element is in, after its own action ran. */
function closeOwningPopover(element: HTMLElement) {
  element.closest<HTMLElement>('[popover]')?.hidePopover();
}

function ItemContent({
  children,
  shortcut,
}: {
  readonly children: ReactNode;
  readonly shortcut: string | undefined;
}) {
  return (
    <>
      <span className={styles.itemLabel}>{children}</span>
      {shortcut === undefined ? null : (
        <kbd className={styles.shortcut} aria-hidden="true">
          {shortcut}
        </kbd>
      )}
    </>
  );
}

export type MenuItemProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> &
  ItemExtras & {
    /** `submit` for items inside a form, so they also work without JavaScript. */
    readonly type: 'button' | 'submit';
  };

/** An action in a `Menu`. */
export function MenuItem({
  type,
  shortcut,
  tone = 'default',
  className,
  children,
  onClick,
  ...buttonProps
}: MenuItemProps) {
  return (
    <li className={cx(styles.entry, tone === 'destructive' && styles.separated)}>
      <button
        type={type}
        data-menu-item=""
        className={cx(styles.item, styles[tone], className)}
        aria-keyshortcuts={shortcut}
        onClick={(event: MouseEvent<HTMLButtonElement>) => {
          onClick?.(event);
          closeOwningPopover(event.currentTarget);
        }}
        {...buttonProps}
      >
        <ItemContent shortcut={shortcut}>{children}</ItemContent>
      </button>
    </li>
  );
}

export type MenuLinkItemProps = LinkProps &
  ItemExtras & {
    readonly linkComponent?: LinkComponent;
  };

/** A link in a `Menu`, for example "Open statistics". */
export function MenuLinkItem({
  shortcut,
  tone = 'default',
  linkComponent: Link = PlainLink,
  className,
  children,
  ...linkProps
}: MenuLinkItemProps) {
  return (
    <li className={cx(styles.entry, tone === 'destructive' && styles.separated)}>
      <Link
        data-menu-item=""
        className={cx(styles.item, styles[tone], className)}
        aria-keyshortcuts={shortcut}
        {...linkProps}
      >
        <ItemContent shortcut={shortcut}>{children}</ItemContent>
      </Link>
    </li>
  );
}
