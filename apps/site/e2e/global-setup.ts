// Starts the website's production server on the current build for the end-to-end tests.
// The returned function stops it again.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { e2ePort, siteEnvironment } from './support/environment.ts';

import type { ChildProcess } from 'node:child_process';

const siteRoot = fileURLToPath(new URL('..', import.meta.url));
const startupTimeoutMs = 30_000;

export default async function globalSetup(): Promise<() => Promise<void>> {
  if (!existsSync(`${siteRoot}build/server/index.js`)) {
    throw new Error('The website is not built. Run the tests with `pnpm test:e2e`.');
  }
  const server = spawn(process.execPath, ['server.ts'], {
    cwd: siteRoot,
    // Only what the server needs: nothing from the developer's shell or .env leaks in.
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...siteEnvironment },
    // Warnings and errors of the server appear in the test output.
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  try {
    await waitUntilReady(server);
  } catch (error) {
    await stopServer(server);
    throw error;
  }
  return () => stopServer(server);
}

/** Polls the start page until the server answers, or fails when it exits or times out. */
async function waitUntilReady(server: ChildProcess): Promise<void> {
  const deadline = Date.now() + startupTimeoutMs;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`The site server exited with code ${String(server.exitCode)}`);
    }
    try {
      // The loopback address, because Node does not resolve *.localhost on every system.
      // The server builds its URLs from SITE_ORIGIN, so the Host header does not matter.
      const response = await fetch(`http://127.0.0.1:${String(e2ePort)}/`);
      if (response.ok) {
        return;
      }
    } catch {
      // Not listening yet.
    }
    await sleep(250);
  }
  throw new Error(`The site server did not answer within ${String(startupTimeoutMs)} ms`);
}

async function stopServer(server: ChildProcess): Promise<void> {
  if (server.exitCode !== null) {
    return;
  }
  const exited = new Promise((resolve) => server.once('exit', resolve));
  server.kill();
  await exited;
}
