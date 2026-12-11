import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { breakpointRem, minWidthQuery } from '../src/tokens/layout.ts';
import { findInvalidWidthQueries } from './support/media-queries.ts';

const repositoryRoot = fileURLToPath(new URL('../../..', import.meta.url));
const SKIPPED_DIRECTORIES = new Set(['node_modules', '.git', 'dist', 'build', 'coverage']);

function* cssFiles(directory: string): Generator<string> {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name) && !entry.name.startsWith('.')) {
        yield* cssFiles(join(directory, entry.name));
      }
    } else if (entry.name.endsWith('.css')) {
      yield join(directory, entry.name);
    }
  }
}

describe('breakpoint queries', () => {
  it('converts breakpoints to rem queries', () => {
    expect(breakpointRem('lg')).toBe(64);
    expect(minWidthQuery('md')).toBe('(width >= 48rem)');
  });

  it('accepts only token widths in range syntax', () => {
    expect(
      findInvalidWidthQueries(`
        @media (width >= 64rem) {}
        @media (width < 30rem) and (prefers-reduced-motion: reduce) {}
        @container (width >= 48rem) {}
        @container ledger (width >= 48rem) {}
        @media (forced-colors: active) {}
        /* @media (min-width: 1px) {} */
      `),
    ).toEqual([]);
    expect(
      findInvalidWidthQueries(`
        @media (min-width: 1024px) {}
        @media (width >= 1024px) {}
        @media (width >= 50rem) {}
        @media (width > 64rem) {}
        @container (max-width: 48rem) {}
      `),
    ).toEqual([
      '(min-width: 1024px)',
      '(width >= 1024px)',
      '(width >= 50rem)',
      '(width > 64rem)',
      '(max-width: 48rem)',
    ]);
  });

  it('are used consistently in every stylesheet of the repository', () => {
    const offenders = [...cssFiles(repositoryRoot)].flatMap((file) =>
      findInvalidWidthQueries(readFileSync(file, 'utf8')).map(
        (prelude) => `${relative(repositoryRoot, file)}: ${prelude}`,
      ),
    );
    expect(offenders).toEqual([]);
  });
});
