import { useEffect, useId, useRef } from 'react';

import { cx } from '../../internal/cx.ts';
import styles from './Dialog.module.css';

import type { MouseEvent, PointerEvent, ReactNode, SyntheticEvent } from 'react';

export interface DialogProps {
  /** Controlled: the dialog opens as a modal when true and closes when false. */
  readonly open: boolean;
  /** Called for Escape, the close button and (except alert dialogs) a click on the backdrop. */
  readonly onClose: () => void;
  readonly title: ReactNode;
  /** Accessible name of the close button, for example "Close". */
  readonly closeLabel: string;
  /** Text that explains the dialog; required for `alertdialog`, which announces it. */
  readonly description?: ReactNode;
  readonly children?: ReactNode;
  /** Buttons at the bottom, below a perforation line. */
  readonly footer?: ReactNode;
  /**
   * `alertdialog` for confirmations that interrupt, such as deleting a link. It does not close
   * on a backdrop click unless `closeOnBackdrop` says so.
   */
  readonly role?: 'dialog' | 'alertdialog';
  /** Whether a click on the backdrop closes the dialog. Default: yes, except for `alertdialog`. */
  readonly closeOnBackdrop?: boolean;
  /** `md` for forms (about 600 px), `sm` for confirmations (about 420 px). */
  readonly size?: 'md' | 'sm';
  readonly className?: string;
}

/**
 * Modal dialog on the native `<dialog>` element: focus moves in and is trapped by the browser,
 * Escape closes, and focus returns to the opener. On desktop it is a ticket with the diagonal
 * cut; below `md` the same element becomes a bottom sheet.
 *
 * Opening needs JavaScript. Every flow that uses a dialog must also exist as a page of its
 * own, so that it works without JavaScript.
 */
export function Dialog({
  open,
  onClose,
  title,
  closeLabel,
  description,
  children,
  footer,
  role = 'dialog',
  closeOnBackdrop = role === 'dialog',
  size = 'md',
  className,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  // Whether the press that ends in a click started on the backdrop: selecting text in a field
  // and letting go outside the dialog also ends in a click on the dialog element.
  const pressedBackdropRef = useRef(false);
  const titleId = `${id}-title`;
  const descriptionId = `${id}-description`;

  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) {
      return;
    }
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    // Escape: keep the state in React, which then closes the element.
    event.preventDefault();
    onClose();
  };

  const handleClose = () => {
    // Closed by the browser, for example by a form with method="dialog".
    if (open) {
      onClose();
    }
  };

  const handlePointerDown = (event: PointerEvent<HTMLDialogElement>) => {
    pressedBackdropRef.current = event.target === event.currentTarget;
  };

  const handleClick = (event: MouseEvent<HTMLDialogElement>) => {
    // The content fills the element, so only a click on the backdrop targets the dialog. It
    // has to start there, too: a drag that began in the dialog never closes it.
    if (closeOnBackdrop && event.target === event.currentTarget && pressedBackdropRef.current) {
      onClose();
    }
  };

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events -- Backdrop click; its keyboard equivalent is Escape (native cancel event).
    <dialog
      ref={ref}
      role={role}
      className={cx(styles.dialog, styles[size], className)}
      aria-labelledby={titleId}
      aria-describedby={description === undefined ? undefined : descriptionId}
      onCancel={handleCancel}
      onClose={handleClose}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
    >
      <div className={styles.content}>
        <span className={styles.handle} aria-hidden="true" />
        <header className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          <button type="button" className={styles.close} aria-label={closeLabel} onClick={onClose}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
              <path d="M3 3l10 10M13 3L3 13" />
            </svg>
          </button>
        </header>
        <div className={styles.body}>
          {description === undefined ? null : (
            <div id={descriptionId} className={styles.description}>
              {description}
            </div>
          )}
          {children}
        </div>
        {footer === undefined ? null : (
          <>
            <div className={styles.tear} aria-hidden="true" />
            <footer className={styles.footer}>{footer}</footer>
          </>
        )}
      </div>
    </dialog>
  );
}
