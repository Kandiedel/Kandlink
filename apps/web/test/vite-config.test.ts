import { matchesGlob } from 'node:path';

import { describe, expect, it } from 'vitest';

import config from '../vite.config.ts';

/** Whether the development server's file watcher ignores a path. */
function ignored(path: string): boolean {
  const patterns = config.server?.watch?.ignored;
  const list = Array.isArray(patterns) ? patterns : [patterns];
  return list.some((pattern) => typeof pattern === 'string' && matchesGlob(path, pattern));
}

describe('development server', () => {
  // A mail written by the file adapter must not reload the page: the confirmation pages
  // of the mail links would reload without their token and show the link as used.
  it('does not watch the mails of the file adapter', () => {
    expect(ignored('apps/web/.mail/2026-12-14-email-change-new.html')).toBe(true);
    expect(ignored('apps/web/e2e/.mail/2026-12-14-email-change-new.html')).toBe(true);
  });

  it('still watches the source files', () => {
    expect(ignored('apps/web/app/routes/confirm-email-change.tsx')).toBe(false);
  });
});
