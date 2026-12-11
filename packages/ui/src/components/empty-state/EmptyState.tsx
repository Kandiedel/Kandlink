import { cx } from '../../internal/cx.ts';
import styles from './EmptyState.module.css';

import type { ReactNode } from 'react';

export interface EmptyStateProps {
  /** Optional heading; leave it out when the surrounding section already has one. */
  readonly title?: ReactNode;
  /** Heading level for `title`, so it fits the outline of the page. */
  readonly headingLevel?: 2 | 3 | 4;
  /** What is missing and what to do next, in one or two sentences. */
  readonly children: ReactNode;
  /** The one clear next action, usually a Button or a link. */
  readonly action?: ReactNode;
  readonly className?: string;
}

/** Three lines meeting in one accent point: the converging-lines motif from docs/design.md. */
function ConvergingLines() {
  return (
    <svg
      className={styles.motif}
      width="96"
      height="48"
      viewBox="0 0 96 48"
      aria-hidden="true"
      focusable="false"
    >
      <path className={styles.lines} d="M0 6C30 6 40 24 60 24M0 24L60 24M0 42C30 42 40 24 60 24" />
      <circle className={styles.point} cx="60" cy="24" r="5" />
    </svg>
  );
}

const headingElements = { 2: 'h2', 3: 'h3', 4: 'h4' } as const;

/** Shown when a list or view has no content yet. */
export function EmptyState({
  title,
  headingLevel = 2,
  children,
  action,
  className,
}: EmptyStateProps) {
  const Heading = headingElements[headingLevel];
  return (
    <div className={cx(styles.empty, className)}>
      <ConvergingLines />
      <div className={styles.body}>
        {title === undefined ? null : <Heading className={styles.title}>{title}</Heading>}
        <div className={styles.text}>{children}</div>
        {action === undefined ? null : <div className={styles.action}>{action}</div>}
      </div>
    </div>
  );
}
