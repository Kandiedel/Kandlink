import { eq } from 'drizzle-orm';

import { users } from './schema/index.ts';

import type { Database } from './client.ts';
import type { UserRole } from '@kandlink/core';

export type RoleChange = 'changed' | 'unchanged' | 'notFound';

/**
 * Gives an account a role (`pnpm admin:grant` / `admin:revoke`). There is no way to do this
 * in the app: whoever runs it has access to the server and its database already. The role
 * is read on every request, so it applies to open sessions at once.
 */
export async function setUserRole(
  db: Database,
  username: string,
  role: UserRole,
): Promise<RoleChange> {
  const [user] = await db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(eq(users.username, username.trim().toLowerCase()));
  if (user === undefined) {
    return 'notFound';
  }
  if (user.role === role) {
    return 'unchanged';
  }
  await db.update(users).set({ role, updatedAt: new Date() }).where(eq(users.id, user.id));
  return 'changed';
}
