import { eq } from 'drizzle-orm';

import { sessions, users } from '../schema/index.ts';

import type { Database } from '../client.ts';
import type { AccountUser, StoredUser, UserRepository } from '@kandlink/core';

const UNIQUE_VIOLATION = '23505';

const conflictByConstraint = {
  users_email_unique: 'email',
  users_username_unique: 'username',
} as const;

const storedUserColumns = {
  id: users.id,
  email: users.email,
  username: users.username,
  role: users.role,
  emailVerifiedAt: users.emailVerifiedAt,
  passwordHash: users.passwordHash,
};

/** PostgreSQL implementation of the account services' user storage. */
export function createUserRepository(db: Database): UserRepository {
  return {
    async findById(id) {
      const [row] = await db.select(storedUserColumns).from(users).where(eq(users.id, id));
      return row === undefined ? null : toAccountUser(row);
    },

    async findStoredById(id) {
      const [row] = await db.select(storedUserColumns).from(users).where(eq(users.id, id));
      return row ?? null;
    },

    async findByEmail(email) {
      // `email` is citext, so this comparison ignores case.
      const [row] = await db.select(storedUserColumns).from(users).where(eq(users.email, email));
      return row ?? null;
    },

    async findByUsername(username) {
      const [row] = await db
        .select(storedUserColumns)
        .from(users)
        .where(eq(users.username, username));
      return row ?? null;
    },

    async create(user) {
      try {
        const [row] = await db.insert(users).values(user).returning(storedUserColumns);
        if (row === undefined) {
          throw new Error('Inserting a user returned no row');
        }
        return { created: true, user: toAccountUser(row) };
      } catch (error) {
        const conflict = uniqueConflict(error);
        if (conflict === undefined) {
          throw error;
        }
        return { created: false, conflict };
      }
    },

    async updatePasswordHash(userId, passwordHash) {
      await db.update(users).set({ passwordHash }).where(eq(users.id, userId));
    },

    async changeUsername(userId, username) {
      try {
        await db.update(users).set({ username }).where(eq(users.id, userId));
        return true;
      } catch (error) {
        if (uniqueConflict(error) === 'username') {
          return false;
        }
        throw error;
      }
    },

    async replacePassword(userId, passwordHash) {
      await db.transaction(async (tx) => {
        await tx.update(users).set({ passwordHash }).where(eq(users.id, userId));
        await tx.delete(sessions).where(eq(sessions.userId, userId));
      });
    },
  };
}

function toAccountUser(row: StoredUser): AccountUser {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    role: row.role,
    emailVerifiedAt: row.emailVerifiedAt,
  };
}

/** Finds the driver error (Drizzle wraps it) and maps its constraint to the conflicting field. */
function uniqueConflict(error: unknown): 'email' | 'username' | undefined {
  for (let current: unknown = error; current instanceof Error; current = current.cause) {
    if ('code' in current && current.code === UNIQUE_VIOLATION && 'constraint' in current) {
      const { constraint } = current;
      if (constraint === 'users_email_unique' || constraint === 'users_username_unique') {
        return conflictByConstraint[constraint];
      }
    }
  }
  return undefined;
}
