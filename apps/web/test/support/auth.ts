import {
  createAbuseReportService,
  createAccountDataService,
  createAccountService,
  createApiKeyService,
  createBlockedDomainService,
  createEmailChangeService,
  createEmailVerificationService,
  createLinkModerationService,
  createLinkService,
  createLinkStatisticsService,
  createPasswordResetService,
  createSessionService,
  noBreachedPasswordCheck,
} from '@kandlink/core';
import {
  fastArgon2,
  InMemoryAbuseReports,
  InMemoryAccountData,
  InMemoryApiKeys,
  InMemoryBlockedDomains,
  InMemoryClickStatistics,
  InMemoryLinkCache,
  InMemoryLinkModeration,
  InMemoryLinks,
  InMemoryPendingEmailChanges,
  InMemorySessions,
  InMemoryUsers,
  InMemoryUserTokens,
  RecordingMailQueue,
} from '@kandlink/core/testing';

import type { AuthServices } from '../../app/lib/session.server.ts';
import type { BreachedPasswordCheck } from '@kandlink/core';

export interface TestAuth {
  readonly services: AuthServices;
  readonly users: InMemoryUsers;
  readonly sessions: InMemorySessions;
  readonly mail: RecordingMailQueue;
  readonly tokens: InMemoryUserTokens;
  readonly emailChanges: InMemoryPendingEmailChanges;
  readonly links: InMemoryLinks;
  readonly clicks: InMemoryClickStatistics;
  readonly linkCache: InMemoryLinkCache;
  readonly apiKeys: InMemoryApiKeys;
  readonly reports: InMemoryAbuseReports;
  readonly domains: InMemoryBlockedDomains;
}

/** The real account, session and link services on in-memory storage, with fast hashing. */
export function createTestAuth(
  breachedPasswords: BreachedPasswordCheck = noBreachedPasswordCheck,
): TestAuth {
  const users = new InMemoryUsers();
  const sessions = new InMemorySessions(users);
  const mail = new RecordingMailQueue();
  const tokens = new InMemoryUserTokens(users, sessions);
  const emailChanges = new InMemoryPendingEmailChanges(users, tokens);
  const links = new InMemoryLinks();
  const clicks = new InMemoryClickStatistics(links);
  const linkCache = new InMemoryLinkCache();
  const apiKeys = new InMemoryApiKeys();
  const usernameOf = (id: string) => users.rows.find((row) => row.id === id)?.username ?? null;
  const reports = new InMemoryAbuseReports(links, usernameOf);
  const domains = new InMemoryBlockedDomains(links, usernameOf);
  const sessionService = createSessionService({ sessions });
  const linkService = createLinkService({
    links,
    listedDomains: links,
    policy: {
      ownHostnames: ['brand.localhost', 'app.brand.localhost', 'short.localhost'],
      blockedDomains: ['blocked.example'],
    },
    extraReservedAliases: new Set(['testbrand']),
  });
  return {
    users,
    sessions,
    mail,
    tokens,
    emailChanges,
    links,
    clicks,
    linkCache,
    apiKeys,
    reports,
    domains,
    services: {
      apiKeys: createApiKeyService({ keys: apiKeys, mail, prefix: 'tb' }),
      accounts: createAccountService({
        users,
        breachedPasswords,
        mail,
        extraReservedUsernames: new Set(['testbrand']),
        argon2Parameters: fastArgon2,
      }),
      accountData: createAccountDataService({
        data: new InMemoryAccountData({
          users,
          sessions,
          tokens,
          emailChanges,
          links,
          clicks,
          apiKeys,
          mail,
          createdAt: new Date(Date.UTC(2026, 0, 2)),
        }),
        users,
        sessions: sessionService,
        shortUrl: (code) => `http://short.localhost/${code}`,
        cache: linkCache,
        argon2Parameters: fastArgon2,
      }),
      sessions: sessionService,
      emailVerification: createEmailVerificationService({ tokens, mail }),
      passwordReset: createPasswordResetService({
        users,
        tokens,
        breachedPasswords,
        mail,
        argon2Parameters: fastArgon2,
      }),
      emailChange: createEmailChangeService({
        users,
        changes: emailChanges,
        mail,
        argon2Parameters: fastArgon2,
      }),
      links: linkService,
      statistics: createLinkStatisticsService({ links: linkService, statistics: clicks }),
      moderation: createLinkModerationService({
        moderation: new InMemoryLinkModeration(links, usernameOf, reports),
        mail,
        cache: linkCache,
      }),
      reports: createAbuseReportService({ reports, mail, notifyOperators: true }),
      domains: createBlockedDomainService({
        domains,
        ownHostnames: ['brand.localhost', 'app.brand.localhost', 'short.localhost'],
      }),
    },
  };
}
