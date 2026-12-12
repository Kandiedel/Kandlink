/**
 * Test helpers for integration tests against a real Valkey (Testcontainers).
 * Requires a running Docker daemon. Never import this from application code.
 */
import { randomBytes } from 'node:crypto';

import { ValkeyContainer } from '@testcontainers/valkey';

/** Must match the valkey image in docker-compose.yml (checked by a unit test). */
export const VALKEY_TEST_IMAGE =
  'valkey/valkey:9.2.2-alpine3.25@sha256:ae04a5023e8dcdcf6aee74542ca38e1e55769bad888e7b2fb99c232b6a63b21a';

export interface TestValkey {
  readonly url: string;
  stop(): Promise<void>;
}

export async function startTestValkey(): Promise<TestValkey> {
  const container = await new ValkeyContainer(VALKEY_TEST_IMAGE)
    .withPassword(randomBytes(16).toString('hex'))
    .start();
  return {
    url: container.getConnectionUrl(),
    stop: async () => {
      await container.stop();
    },
  };
}
