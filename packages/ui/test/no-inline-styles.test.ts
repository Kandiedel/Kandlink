import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const sourceDir = fileURLToPath(new URL('../src', import.meta.url));

function componentFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return componentFiles(path);
    }
    return path.endsWith('.tsx') ? [path] : [];
  });
}

// The apps send a Content Security Policy without 'unsafe-inline' for styles, so a server
// rendered `style` attribute would be blocked. Components style themselves with classes.
describe('UI components', () => {
  it.each(componentFiles(sourceDir).map((path) => [path.slice(sourceDir.length + 1), path]))(
    '%s sets no inline styles',
    (_name, path) => {
      expect(readFileSync(path, 'utf8')).not.toMatch(/\bstyle=\{/);
    },
  );
});
