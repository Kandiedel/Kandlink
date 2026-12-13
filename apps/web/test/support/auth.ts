import {
  createAccountService,
  createEmailVerificationService,
  createPasswordResetService,
  createSessionService,
  noBreachedPasswordCheck,
} from '@kandlink/core';
import {
  fastArgon2,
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
}

/** The real account and session services on in-memory storage, with fast hashing. */
export function createTestAuth(
  breachedPasswords: BreachedPasswordCheck = noBreachedPasswordCheck,
): TestAuth {
  const users = new InMemoryUsers();
  const sessions = new InMemorySessions(users);
  const mail = new RecordingMailQueue();
  const tokens = new InMemoryUserTokens(users, sessions);
  return {
    users,
    sessions,
    mail,
    tokens,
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
    },
  };
}
