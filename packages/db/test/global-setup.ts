import { startTestDatabase } from '../src/testing.ts';

import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrls: { ownerUrl: string; appUrl: string; redirectUrl: string; apiUrl: string };
  }
}

/** One database container per test run; tests isolate themselves with their own data. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const database = await startTestDatabase();
  project.provide('databaseUrls', {
    ownerUrl: database.ownerUrl,
    appUrl: database.appUrl,
    redirectUrl: database.redirectUrl,
    apiUrl: database.apiUrl,
  });
  return () => database.stop();
}
