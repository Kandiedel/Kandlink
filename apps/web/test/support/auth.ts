import {
  createAccountService,
  createEmailChangeService,
  createEmailVerificationService,
  createLinkService,
  createLinkStatisticsService,
  createPasswordResetService,
  createSessionService,
  noBreachedPasswordCheck,
} from '@kandlink/core';
import {
  fastArgon2,
  InMemoryClickStatistics,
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
  const linkService = createLinkService({
    links,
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
    services: {
      accounts: createAccountService({
        users,
        breachedPasswords,
        mail,
        extraReservedUsernames: new Set(['testbrand']),
        argon2Parameters: fastArgon2,
      }),
      sessions: createSessionService({ sessions }),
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
    },
  };
}
