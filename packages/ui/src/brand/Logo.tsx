import { markPaths, markViewBox } from './mark.ts';
import styles from './Logo.module.css';

import type { CSSProperties, SVGProps } from 'react';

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

export interface WordmarkProps {
  /** The brand name, taken from the site configuration (never hardcoded). */
  readonly name: string;
  /** Height of the mark in px. The text scales with it (docs/design.md, Wordmark lockup). */
  readonly size?: number;
  readonly className?: string;
}

/** The mark followed by the brand name in lowercase, as one accessible unit. */
export function Wordmark({ name, size = 24, className }: WordmarkProps) {
  const classes = [styles.wordmark, className].filter(Boolean).join(' ');
  const style: CSSProperties & Record<'--wordmark-size', string> = {
    '--wordmark-size': `${String(size)}px`,
  };
  return (
    <span className={classes} style={style}>
      <LogoMark className={styles.mark} />
      <span className={styles.name}>{name.toLowerCase()}</span>
    </span>
  );
}
