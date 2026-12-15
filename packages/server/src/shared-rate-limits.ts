import { defineRateLimitRule } from '@kandlink/rate-limit';

/**
 * Attempts to create a link per account (user ID), against mass creation of spam links.
 * The web app and the API share one budget: a key cannot double what the dashboard allows.
 * Counted before the input is checked. Without Valkey link creation is refused (503).
 */
export const linkCreationRule = defineRateLimitRule({
  name: 'link-create-account',
  limit: 50,
  windowSeconds: 60 * 60,
  whenUnavailable: 'deny',
});

/**
 * The Valkey key prefix of `linkCreationRule` in every app: the web app's, where the rule
 * began, so its counts stay valid.
 */
export const linkCreationKeyPrefix = 'web';
