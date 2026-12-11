/**
 * Geometry of the approved logo mark (assets/brand/kandlink-mark.svg): a stem and two
 * wedges that meet in one point. test/mark.test.ts keeps this module and the SVG file in sync.
 */
export const markViewBox = '0 0 463 519.03';

export const markPaths = [
  // Stem with the diagonally cut foot.
  'M0 36A36 36 0 0 1 36 0L168 0A36 36 0 0 1 204 36L204 259L42.3 508.53A23 23 0 0 1 0 496.03Z',
  // Upper wedge.
  'M204 259L385.35 17.2A43 43 0 0 1 419.75 0L420 0A43 43 0 0 1 463 43L463 212A47 47 0 0 1 416 259Z',
  // Lower wedge.
  'M204 259L445.8 440.35A43 43 0 0 1 463 474.75L463 475A43 43 0 0 1 420 518L251 518A47 47 0 0 1 204 471Z',
] as const;

/** Width divided by height, for sizing the mark from a given height. */
export const markAspectRatio = 463 / 519.03;
