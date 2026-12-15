import { defineRateLimitRule } from '@kandlink/rate-limit';

/** Limits of the API. Its keys in Valkey start with `api:`, apart from the web app's. */
export const apiRateLimitRules = {
  /**
   * Requests per key. Generous for scripts and integrations, and a cap for a leaked key.
   * Without Valkey the API stays usable: every request still needs a valid key.
   */
  keyRequests: defineRateLimitRule({
    name: 'api-key',
    limit: 120,
    windowSeconds: 60,
    whenUnavailable: 'allow',
  }),
  /**
   * Requests with a key that is not valid, per client address. Checked before the key is
   * looked up and counted only when it fails. A key has about 186 random bits and cannot
   * be guessed, so this limit spares the database rather than protecting keys; without
   * Valkey the API therefore stays usable.
   */
  authFailures: defineRateLimitRule({
    name: 'api-auth-failure-ip',
    limit: 30,
    windowSeconds: 60,
    whenUnavailable: 'allow',
  }),
} as const;
