/** Only functional state changes animate; everything is off under prefers-reduced-motion. */
export const motion = {
  duration: '150ms',
  easing: 'cubic-bezier(0.2, 0, 0, 1)',
} as const;
