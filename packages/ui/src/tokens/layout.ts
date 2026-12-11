/** 4 px based spacing scale. The key is the multiple of 4 px. */
export const spacing = {
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  7: 28,
  8: 32,
  10: 40,
  12: 48,
  16: 64,
  22: 88,
} as const;

/** Spacing that grows with the viewport, as min/max px (docs/design.md, Layout). */
export const fluidSpacing = {
  gutter: { min: 16, max: 48 },
  section: { min: 48, max: 88 },
} as const;

/** Breakpoints in px, defined once for all apps (mobile first: "from this width up"). */
export const breakpoints = {
  sm: 480,
  md: 768,
  lg: 1024,
  xl: 1280,
  '2xl': 1440,
} as const;

export type Breakpoint = keyof typeof breakpoints;

/**
 * Breakpoint in rem, as media and container queries use it. rem follows the user's browser
 * font size, so layouts switch earlier for people who enlarge the text.
 */
export function breakpointRem(name: Breakpoint): number {
  return breakpoints[name] / 16;
}

/**
 * The query for "from this breakpoint up", e.g. `(width >= 64rem)` for `lg`. CSS writes the
 * same text literally; a test makes sure only these values are used (docs/design.md, Layout).
 */
export function minWidthQuery(name: Breakpoint): string {
  return `(width >= ${String(breakpointRem(name))}rem)`;
}

/** Width from which the web app switches from the bottom tab bar to the ticket stub strip. */
export const navigationBreakpoint: Breakpoint = 'lg';

export const containerMaxWidth = 1280;

/** Minimum size of any touch target in px. */
export const minTouchTarget = 44;
