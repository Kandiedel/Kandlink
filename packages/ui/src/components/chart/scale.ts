/** Treats missing, negative and non-finite values as zero, since counts cannot be negative. */
export function sanitize(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Largest value of a series, at least 0. */
export function maxOf(values: readonly number[]): number {
  return values.reduce((max, value) => Math.max(max, sanitize(value)), 0);
}

/** Rounds to one decimal, which keeps SVG output short and stable in tests. */
export function round(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Polyline points for a sparkline in a `width` x `height` box with `inset` px kept free at
 * top and bottom for the stroke. A single value is drawn as a flat line.
 */
export function sparklinePoints(
  values: readonly number[],
  width: number,
  height: number,
  inset = 2,
): string {
  const series = values.length === 1 ? [values[0] ?? 0, values[0] ?? 0] : values;
  if (series.length === 0) {
    return '';
  }
  const max = maxOf(series);
  const step = width / (series.length - 1);
  const usable = height - inset * 2;
  return series
    .map((value, index) => {
      const ratio = max === 0 ? 0 : sanitize(value) / max;
      return `${String(round(index * step))},${String(round(height - inset - ratio * usable))}`;
    })
    .join(' ');
}
