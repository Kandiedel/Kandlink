// Starts everything the end-to-end tests run against: PostgreSQL and Valkey in containers
// (Testcontainers, like the integration tests) and the app's production server on the
// current build. The returned function stops all of it again.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { startTestDatabase } from '@kandlink/db/testing';
import { startTestValkey } from '@kandlink/rate-limit/testing';

import {
  appEnvironment,
  e2eDatabaseUrlVariable,
  e2ePort,
  mailDirectory,
} from './support/environment.ts';

import type { ChildProcess } from 'node:child_process';

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const startupTimeoutMs = 30_000;

export default async function globalSetup(): Promise<() => Promise<void>> {
  if (!existsSync(`${appRoot}build/server/index.js`)) {
    throw new Error('The web app is not built. Run the tests with `pnpm test:e2e`.');
  }
  // Mails of earlier runs must not satisfy the assertions of this one.
  await rm(mailDirectory, { recursive: true, force: true });
  const [database, valkey] = await Promise.all([startTestDatabase(), startTestValkey()]);
  // The test workers start after this and inherit it: `grantAdmin` (fixtures.ts) needs it.
  process.env[e2eDatabaseUrlVariable] = database.appUrl;
  const server = spawn(process.execPath, ['server.ts'], {
    cwd: appRoot,
    // Only what the server needs: nothing from the developer's shell or .env leaks in.
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      ...appEnvironment,
      DATABASE_URL: database.appUrl,
      VALKEY_URL: valkey.url,
      CSRF_SECRET: randomSecret(),
      RATE_LIMIT_KEY_SECRET: randomSecret(),
    },
    // Warnings and errors of the server appear in the test output.
    stdio: ['ignore', 'inherit', 'inherit'],
  });

  const stop = async () => {
    await stopServer(server);
    await Promise.all([database.stop(), valkey.stop()]);
  };
  try {
    await waitUntilReady(server);
  } catch (error) {
    await stop();
    throw error;
  }
  return stop;
}

function randomSecret(): string {
  return randomBytes(32).toString('base64url');
}

/** Polls the sign-in page until the server answers, or fails when it exits or times out. */
async function waitUntilReady(server: ChildProcess): Promise<void> {
  const deadline = Date.now() + startupTimeoutMs;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`The app server exited with code ${String(server.exitCode)}`);
    }
    try {
      // The loopback address, because Node does not resolve *.localhost on every system.
      // The server builds its URLs from APP_ORIGIN, so the Host header does not matter.
      const response = await fetch(`http://127.0.0.1:${String(e2ePort)}/login`);
      if (response.ok) {
        return;
      }
    } catch {
      // Not listening yet.
    }
    await sleep(250);
  }
  throw new Error(`The app server did not answer within ${String(startupTimeoutMs)} ms`);
}

async function stopServer(server: ChildProcess): Promise<void> {
  if (server.exitCode !== null) {
    return;
  }
  const exited = new Promise((resolve) => server.once('exit', resolve));
  server.kill();
  await exited;
}
