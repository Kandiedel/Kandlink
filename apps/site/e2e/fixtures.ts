// The Playwright `test` for the website: every test fails on Content Security Policy
// violations and uncaught errors in the page.
import { test as base, expect } from '@playwright/test';

import type { Page } from '@playwright/test';

export { expect };

interface Fixtures {
  /** Collects CSP violations and page errors and fails the test when there are any. */
  readonly pageProblems: string[];
}

export const test = base.extend<Fixtures>({
  pageProblems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error' && message.text().includes('Content Security Policy')) {
          problems.push(`CSP: ${message.text()}`);
        }
      });
      page.on('pageerror', (error) => {
        problems.push(`Page error: ${error.message}`);
      });
      await use(problems);
      expect(problems, 'CSP violations and page errors').toEqual([]);
    },
    { auto: true },
  ],
});

/** Horizontal overflow of the page in pixels: 0 means nothing sticks out sideways. */
export function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() =>
    Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
  );
}
