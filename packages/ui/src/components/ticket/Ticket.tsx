import { cx } from '../../internal/cx.ts';
import styles from './Ticket.module.css';

import type { HTMLAttributes } from 'react';

export const ticketElements = ['div', 'section', 'aside', 'article'] as const;
export type TicketElement = (typeof ticketElements)[number];

export interface TicketProps extends HTMLAttributes<HTMLElement> {
  /** Element to render. Use `section` or `aside` with an accessible name for landmarks. */
  readonly as?: TicketElement;
  /** Size of the diagonal cut and the padding: `lg` for panels, `sm` for compact tickets. */
  readonly size?: 'lg' | 'sm';
}

/**
 * Inverted surface with the diagonal cut at the top right. Inside, the text, muted, error and
 * line colours switch to their ticket values, so nested components keep their contrast.
 */
export function Ticket({ as: Element = 'div', size = 'lg', className, ...props }: TicketProps) {
  return <Element className={cx(styles.ticket, styles[size], className)} {...props} />;
}

export interface TicketTearProps {
  readonly className?: string;
}

/** Dashed perforation line between two parts of a ticket. Decorative only. */
export function TicketTear({ className }: TicketTearProps) {
  return <div className={cx(styles.tear, className)} aria-hidden="true" />;
}
