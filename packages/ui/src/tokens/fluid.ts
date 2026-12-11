import { fluidRange } from './typography.ts';

const ROOT_FONT_SIZE = 16;

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function rem(px: number): string {
  return `${String(round(px / ROOT_FONT_SIZE))}rem`;
}

/**
 * Returns a CSS length that is `min` px at the smallest and `max` px at the largest
 * viewport of `fluidRange`, linear in between. The preferred value mixes rem and vw so
 * that browser zoom and the user's font size setting still apply.
 */
export function fluid(min: number, max: number): string {
  if (min === max) {
    return rem(min);
  }
  const { minViewport, maxViewport } = fluidRange;
  const slope = (max - min) / (maxViewport - minViewport);
  const intercept = min - slope * minViewport;
  const [low, high] = min < max ? [min, max] : [max, min];
  return `clamp(${rem(low)}, ${rem(intercept)} + ${String(round(slope * 100))}vw, ${rem(high)})`;
}
