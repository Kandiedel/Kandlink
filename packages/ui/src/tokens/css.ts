import { colorTokenNames, colors, fallbackTheme, themeNames } from './colors.ts';
import { fluid } from './fluid.ts';
import { containerMaxWidth, fluidSpacing, minTouchTarget, spacing } from './layout.ts';
import { motion } from './motion.ts';
import { borders, cuts, focusRing, radii } from './shape.ts';
import { fontFamilies, fontWeights, typeScale } from './typography.ts';

import type { ColorTokens, ThemeName } from './colors.ts';

type Declarations = readonly (readonly [name: string, value: string])[];

function block(selector: string, declarations: Declarations): string {
  const body = declarations.map(([name, value]) => `  --${name}: ${value};`).join('\n');
  return `${selector} {\n${body}\n}`;
}

function colorDeclarations(theme: ThemeName): Declarations {
  const tokens: ColorTokens = colors[theme];
  return [
    ['color-scheme', theme],
    ...colorTokenNames.map((name): [string, string] => [`color-${name}`, tokens[name]]),
  ];
}

function cutPolygon(size: number): string {
  return `polygon(0 0, calc(100% - ${String(size)}px) 0, 100% ${String(size)}px, 100% 100%, 0 100%)`;
}

function staticDeclarations(): Declarations {
  return [
    ['font-sans', fontFamilies.sans],
    ['font-mono', fontFamilies.mono],
    ...Object.entries(fontWeights).map(([name, value]): [string, string] => [
      `font-weight-${name}`,
      String(value),
    ]),
    ...Object.entries(typeScale).flatMap(([name, step]): [string, string][] => [
      [`text-${name}-size`, fluid(step.min, step.max)],
      [`text-${name}-line-height`, String(step.lineHeight)],
      [`text-${name}-tracking`, `${String(step.tracking)}em`],
    ]),
    ...Object.entries(spacing).map(([name, px]): [string, string] => [
      `space-${name}`,
      `${String(px)}px`,
    ]),
    ...Object.entries(fluidSpacing).map(([name, range]): [string, string] => [
      `space-${name}`,
      fluid(range.min, range.max),
    ]),
    ['container-max', `${String(containerMaxWidth)}px`],
    ['touch-target', `${String(minTouchTarget)}px`],
    ...Object.entries(radii).map(([name, value]): [string, string] => [`radius-${name}`, value]),
    ...Object.entries(cuts).flatMap(([name, px]): [string, string][] => [
      [`cut-${name}`, `${String(px)}px`],
      [`clip-cut-${name}`, cutPolygon(px)],
    ]),
    ...Object.entries(borders).map(([name, value]): [string, string] => [`border-${name}`, value]),
    ['focus-ring-width', focusRing.width],
    ['focus-ring-offset', focusRing.offset],
    ['motion-duration', motion.duration],
    ['motion-easing', motion.easing],
  ];
}

export const GENERATED_HEADER =
  '/* Generated from packages/ui/src/tokens by `pnpm --filter @kandlink/ui tokens`. Do not edit. */';

/**
 * Renders all tokens as CSS custom properties. `<html data-theme="dark|light">` forces a
 * theme. Any other value (the app renders `system`) or no attribute follows
 * `prefers-color-scheme`, with the fallback theme for browsers that do not report one.
 */
export function renderTokensCss(): string {
  const others = themeNames.filter((theme) => theme !== fallbackTheme);
  const blocks = [
    block(':root', staticDeclarations()),
    block(`:root,\n:root[data-theme='${fallbackTheme}']`, colorDeclarations(fallbackTheme)),
    ...others.flatMap((theme) => [
      mediaBlock(
        `(prefers-color-scheme: ${theme})`,
        block(`:root:not(${forcedThemeSelectors(theme)})`, colorDeclarations(theme)),
      ),
      block(`:root[data-theme='${theme}']`, colorDeclarations(theme)),
    ]),
  ];
  return `${GENERATED_HEADER}\n\n${blocks.join('\n\n')}\n`;
}

/** `[data-theme='…']` for every theme except `theme`: an explicit choice beats the system. */
function forcedThemeSelectors(theme: ThemeName): string {
  return themeNames
    .filter((name) => name !== theme)
    .map((name) => `[data-theme='${name}']`)
    .join(', ');
}

function mediaBlock(condition: string, content: string): string {
  const indented = content
    .split('\n')
    .map((line) => (line === '' ? line : `  ${line}`))
    .join('\n');
  return `@media ${condition} {\n${indented}\n}`;
}
