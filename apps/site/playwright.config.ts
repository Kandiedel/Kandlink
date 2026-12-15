// End-to-end tests (`pnpm test:e2e`): real browsers against the production build of the
// website (e2e/global-setup.ts). Uses the browsers installed for the web app's tests
// (`pnpm --filter @kandlink/web exec playwright install chromium webkit`).
import { defineConfig, devices } from '@playwright/test';

import { siteOrigin } from './e2e/support/environment.ts';

const ci = process.env.CI !== undefined;

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  forbidOnly: ci,
  // A flaky end-to-end test is a bug to fix, not to retry away.
  retries: 0,
  reporter: ci
    ? [['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: siteOrigin,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  // The phones and the desktop the website is designed for (mobile first).
  projects: [
    { name: 'iphone', use: { ...devices['iPhone 17'] } },
    { name: 'pixel', use: { ...devices['Pixel 9'] } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
});
