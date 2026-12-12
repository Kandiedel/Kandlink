import {
  createAccountService,
  createSessionService,
  noBreachedPasswordCheck,
} from '@kandlink/core';
import { fastArgon2, InMemorySessions, InMemoryUsers } from '@kandlink/core/testing';

import type { AuthServices } from '../../app/lib/session.server.ts';
import type { BreachedPasswordCheck } from '@kandlink/core';

export interface TestAuth {
  readonly services: AuthServices;
  readonly users: InMemoryUsers;
  readonly sessions: InMemorySessions;
}

/** The real account and session services on in-memory storage, with fast hashing. */
export function createTestAuth(
  breachedPasswords: BreachedPasswordCheck = noBreachedPasswordCheck,
): TestAuth {
  const users = new InMemoryUsers();
  const sessions = new InMemorySessions(users);
  return {
    users,
    sessions,
    services: {
      accounts: createAccountService({
        users,
        breachedPasswords,
        extraReservedUsernames: new Set(['testbrand']),
        argon2Parameters: fastArgon2,
      }),
      sessions: createSessionService({ sessions }),
    },
  };
}
