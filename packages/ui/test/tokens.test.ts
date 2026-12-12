import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { contrastRatio } from '../src/contrast.ts';
import { colors, themeNames } from '../src/tokens/colors.ts';
import { renderTokensCss } from '../src/tokens/css.ts';
import { fluid } from '../src/tokens/fluid.ts';

import type { ColorTokens } from '../src/tokens/colors.ts';

const BACKGROUNDS = ['bg', 'surface', 'surface-2'] as const satisfies (keyof ColorTokens)[];
const TEXT = [
  'text',
  'text-2',
  'muted',
  'accent',
  'error',
] as const satisfies (keyof ColorTokens)[];

describe('generated tokens.css', () => {
  it('is up to date with the token source (run `pnpm --filter @kandlink/ui tokens`)', () => {
    const committed = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
    expect(committed).toBe(renderTokensCss());
  });

  it('follows the system setting unless data-theme forces a theme', () => {
    const css = renderTokensCss();
    expect(css).toContain(":root,\n:root[data-theme='dark'] {\n  --color-scheme: dark;");
    expect(css).toContain(
      "@media (prefers-color-scheme: light) {\n  :root:not([data-theme='dark']) {\n    --color-scheme: light;",
    );
    expect(css).toContain(":root[data-theme='light'] {\n  --color-scheme: light;");
  });

  it('orders the system rule after the fallback so that it wins without a forced theme', () => {
    const css = renderTokensCss();
    expect(css.indexOf('@media (prefers-color-scheme: light)')).toBeGreaterThan(
      css.indexOf(":root[data-theme='dark']"),
    );
  });
});

describe.each(themeNames)('%s theme contrast (WCAG 2.2 AA)', (theme) => {
  const palette = colors[theme];

  it.each(TEXT.flatMap((text) => BACKGROUNDS.map((bg) => [text, bg] as const)))(
    '%s on %s is at least 4.5:1',
    (text, bg) => {
      expect(contrastRatio(palette[text], palette[bg])).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(BACKGROUNDS)('control-border on %s is at least 3:1', (bg) => {
    expect(contrastRatio(palette['control-border'], palette[bg])).toBeGreaterThanOrEqual(3);
  });

  it('text on the accent and its hover state is at least 4.5:1', () => {
    expect(contrastRatio(palette['on-accent'], palette.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(palette['on-accent'], palette['accent-hover'])).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it.each(['ticket-text', 'ticket-muted', 'ticket-error'] as const)(
    '%s on the ticket is at least 4.5:1',
    (token) => {
      expect(contrastRatio(palette[token], palette.ticket)).toBeGreaterThanOrEqual(4.5);
    },
  );
});

describe('fluid', () => {
  it('returns a fixed rem value when both ends are equal', () => {
    expect(fluid(16, 16)).toBe('1rem');
  });

  it('interpolates linearly between 360 px and 1440 px viewports', () => {
    // 38 px at 360 px and 76 px at 1440 px: slope 38 / 1080, intercept 25.333 px.
    expect(fluid(38, 76)).toBe('clamp(2.375rem, 1.583rem + 3.519vw, 4.75rem)');
  });
});
