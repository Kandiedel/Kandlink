export { setUserRole } from './admin-role.ts';
export type { RoleChange } from './admin-role.ts';
export { createDatabase } from './client.ts';
export {
  loadApiDatabaseUrl,
  loadClickAggregationEnv,
  loadDatabaseUrl,
  loadMigrationEnv,
  loadRedirectDatabaseUrl,
} from './env.ts';
export { connectionErrorHint } from './errors.ts';
export { migrationsFolder, runMigrations } from './migrate.ts';
export { provisionApiRole, provisionAppRole, provisionRedirectRole } from './provision.ts';
export { createAccountDataRepository } from './repositories/account-data.ts';
export { createApiKeyAuthRepository, createApiKeyRepository } from './repositories/api-keys.ts';
export { createAbuseReportRepository } from './repositories/abuse-reports.ts';
export {
  createBlockedDomainLookup,
  createBlockedDomainRepository,
  createBlockedDomainSource,
} from './repositories/blocked-domains.ts';
export { createLinkModerationRepository } from './repositories/link-moderation.ts';
export { createLinkRepository } from './repositories/links.ts';
export { createMailOutboxRepository } from './repositories/mail-outbox.ts';
export { createPendingEmailChangeRepository } from './repositories/pending-email-changes.ts';
export { createCleanup } from './repositories/cleanup.ts';
export { createClickAggregator } from './repositories/click-aggregation.ts';
export { createClickStatisticsRepository } from './repositories/click-statistics.ts';
export { createClickWriter } from './repositories/clicks.ts';
export { createRedirectTargetSource } from './repositories/redirects.ts';
export { createSessionRepository } from './repositories/sessions.ts';
export { createUserTokenRepository } from './repositories/user-tokens.ts';
export { createUserRepository } from './repositories/users.ts';
export * as schema from './schema/index.ts';

export type { Database, DatabaseConnection, DatabaseOptions } from './client.ts';
export type { DatabaseRole } from './errors.ts';
export type { ClickAggregationEnv, MigrationEnv } from './env.ts';
export type { LinkRepositoryOptions } from './repositories/links.ts';
