import { cx } from '../../internal/cx.ts';
import { PlainLink } from '../../internal/link.tsx';
import styles from './Button.module.css';

import type { LinkComponent, LinkProps } from '../../internal/link.tsx';
import type { ButtonHTMLAttributes, MouseEvent } from 'react';

export const buttonVariants = ['primary', 'secondary', 'destructive'] as const;
export type ButtonVariant = (typeof buttonVariants)[number];

/** A button that can be busy needs the text screen readers announce while it is. */
type BusyProps =
  | { readonly busy?: undefined; readonly busyLabel?: undefined }
  | {
      /**
       * Shows a progress indicator and ignores activation, while the button stays focusable
       * so keyboard and screen reader users do not lose their place.
       */
      readonly busy: boolean;
      /** Read by screen readers while busy, for example "Saving". */
      readonly busyLabel: string;
    };

export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> &
  BusyProps & {
    /**
     * Required on purpose: a native button submits its form by default, which is easy to
     * miss. Forms that must work without JavaScript use `submit`.
     */
    readonly type: 'button' | 'submit' | 'reset';
    readonly variant?: ButtonVariant;
  };

/** Native button in the three variants from docs/design.md (Components and states). */
export function Button({
  type,
  variant = 'primary',
  busy = false,
  busyLabel,
  className,
  children,
  onClick,
  ...buttonProps
}: ButtonProps) {
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (busy) {
      // Also stops a second form submission while the first one is still running.
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };

  return (
    <button
      type={type}
      className={cx(styles.button, styles[variant], className)}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      onClick={handleClick}
      {...buttonProps}
    >
      {busy ? <span className={styles.spinner} aria-hidden="true" /> : null}
      <span className={styles.label}>{children}</span>
      {busy ? <span className="visually-hidden">{busyLabel}</span> : null}
    </button>
  );
}

export type ButtonLinkProps = LinkProps & {
  readonly variant?: ButtonVariant;
  /** Router link to use instead of `<a>` (see `LinkComponent`). */
  readonly linkComponent?: LinkComponent;
};

/**
 * A link that looks like a button, for actions that lead to a page, such as "New link".
 * It stays a link for assistive technology, because activating it navigates.
 */
export function ButtonLink({
  variant = 'primary',
  linkComponent: Link = PlainLink,
  className,
  children,
  ...linkProps
}: ButtonLinkProps) {
  return (
    <Link className={cx(styles.button, styles[variant], className)} {...linkProps}>
      <span className={styles.label}>{children}</span>
    </Link>
  );
}
