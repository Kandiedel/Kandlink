import { breakpoints } from '../../src/tokens/layout.ts';

const allowedRem = Object.values(breakpoints).map((px) => String(px / 16));

const allowedCondition = new RegExp(
  String.raw`\(\s*width\s*(?:>=|<)\s*(?:${allowedRem.map((rem) => rem.replace('.', String.raw`\.`)).join('|')})rem\s*\)`,
  'g',
);

/**
 * Returns every `@media` or `@container` prelude in `css` that tests the width in any other
 * way than `(width >= Xrem)` or `(width < Xrem)` with X taken from the breakpoint tokens.
 * Conditions that do not involve the width, such as `prefers-reduced-motion`, are ignored.
 */
export function findInvalidWidthQueries(css: string): string[] {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const preludes = withoutComments.matchAll(/@(?:media|container)\b([^{]*)\{/g);
  const invalid: string[] = [];
  for (const [, prelude = ''] of preludes) {
    if (/width/i.test(prelude.replace(allowedCondition, ''))) {
      invalid.push(prelude.trim());
    }
  }
  return invalid;
}
