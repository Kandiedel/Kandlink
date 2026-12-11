/** Viewport widths between which fluid sizes scale linearly (docs/design.md). */
export const fluidRange = { minViewport: 360, maxViewport: 1440 } as const;

export const fontFamilies = {
  sans: "'Host Grotesk', ui-sans-serif, system-ui, sans-serif",
  mono: "'IBM Plex Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace",
} as const;

export const fontWeights = { regular: 400, medium: 500, semibold: 600, bold: 700 } as const;

export interface TypeStep {
  /** Size in px at the smallest viewport. */
  readonly min: number;
  /** Size in px at the largest viewport. */
  readonly max: number;
  readonly lineHeight: number;
  /** Letter spacing in em. */
  readonly tracking: number;
}

export const typeScale = {
  display: { min: 38, max: 76, lineHeight: 1, tracking: -0.04 },
  h1: { min: 30, max: 52, lineHeight: 1.04, tracking: -0.03 },
  h2: { min: 24, max: 44, lineHeight: 1.08, tracking: -0.03 },
  h3: { min: 20, max: 26, lineHeight: 1.2, tracking: -0.02 },
  'body-lg': { min: 18, max: 20, lineHeight: 1.5, tracking: 0 },
  body: { min: 16, max: 16, lineHeight: 1.55, tracking: 0 },
  small: { min: 13, max: 14, lineHeight: 1.45, tracking: 0 },
  'code-lg': { min: 21, max: 30, lineHeight: 1.15, tracking: -0.01 },
} as const satisfies Record<string, TypeStep>;

export type TypeStepName = keyof typeof typeScale;
