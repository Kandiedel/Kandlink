import { markPaths, markViewBox } from './mark.ts';
import styles from './Logo.module.css';

import type { SVGProps } from 'react';

export interface LogoMarkProps extends Omit<
  SVGProps<SVGSVGElement>,
  'children' | 'viewBox' | 'role' | 'aria-label'
> {
  /**
   * Accessible name, usually the brand name from the site configuration. Without a label
   * the mark is treated as decorative and hidden from assistive technology.
   */
  readonly label?: string;
}

/**
 * The logo mark in `currentColor`, so it follows the theme's text colour. The mark is never
 * recoloured with the accent, never outlined and never distorted (docs/design.md, Logo).
 */
export function LogoMark({ label, ...svgProps }: LogoMarkProps) {
  const a11y =
    label === undefined
      ? ({ 'aria-hidden': true } as const)
      : ({ role: 'img', 'aria-label': label } as const);
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={markViewBox}
      fill="currentColor"
      focusable="false"
      {...a11y}
      {...svgProps}
    >
      {markPaths.map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  );
}

/** Mark heights in px. 20 px is the smallest allowed lockup (docs/design.md, Logo). */
export const wordmarkSizes = { sm: 20, md: 24, lg: 32, xl: 56 } as const;

export type WordmarkSize = keyof typeof wordmarkSizes;

export interface WordmarkProps {
  /** The brand name, taken from the site configuration (never hardcoded). */
  readonly name: string;
  /**
   * Height of the mark; the text scales with it (docs/design.md, Wordmark lockup). Sizes are
   * fixed steps so that no inline style is needed, which the Content Security Policy blocks.
   */
  readonly size?: WordmarkSize;
  readonly className?: string;
}

/** The mark followed by the brand name in lowercase, as one accessible unit. */
export function Wordmark({ name, size = 'md', className }: WordmarkProps) {
  const classes = [styles.wordmark, styles[size], className].filter(Boolean).join(' ');
  return (
    <span className={classes}>
      <LogoMark className={styles.mark} />
      <span className={styles.name}>{name.toLowerCase()}</span>
    </span>
  );
}
