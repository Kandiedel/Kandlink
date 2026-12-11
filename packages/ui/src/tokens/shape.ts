/**
 * Corner radii follow the logo: rounded outer corners with one small "tail" corner at the
 * bottom left. Values are CSS `border-radius` shorthands (top-left, top-right, bottom-right,
 * bottom-left).
 */
export const radii = {
  tail: '14px 14px 14px 3px',
  ctrl: '12px 12px 12px 3px',
  badge: '8px 8px 8px 2px',
  key: '6px 6px 6px 2px',
  /** Surfaces with a diagonal cut: the cut corner itself has no radius. */
  ticket: '18px 0 18px 18px',
  round: '999px',
} as const;

/** Size of the single diagonal cut at the top right of large and small surfaces, in px. */
export const cuts = { lg: 20, sm: 12 } as const;

export const borders = {
  hairline: '1px',
  control: '1.5px',
  /** Width of the perforation ("tear") line inside tickets and the navigation strip. */
  tear: '2px',
} as const;

export const focusRing = { width: '2px', offset: '2px' } as const;
