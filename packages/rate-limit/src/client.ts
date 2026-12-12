import { createClient } from '@redis/client';

export interface ValkeyClientOptions {
  /** Called for connection errors; the client keeps reconnecting in the background. */
  readonly onError: (error: unknown) => void;
}

/**
 * A Valkey client for request paths: it never makes a request wait for Valkey. Commands
 * fail at once while the connection is down (no offline queue) and after 250 ms otherwise,
 * so callers can apply their fallback instead of hanging.
 */
export function createValkeyClient(url: string, { onError }: ValkeyClientOptions) {
  const client = createClient({
    url,
    disableOfflineQueue: true,
    commandOptions: { timeout: 250, rejectInFlight: true },
    socket: {
      connectTimeout: 2_000,
      // 100 ms, 200 ms, 400 ms, ... up to 5 s between attempts, forever.
      reconnectStrategy: (retries: number) => Math.min(100 * 2 ** retries, 5_000),
    },
  });
  client.on('error', onError);
  return client;
}

export type ValkeyClient = ReturnType<typeof createValkeyClient>;
