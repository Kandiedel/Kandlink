/** PostgreSQL SQLSTATE for a rejected password (`invalid_password`). */
const INVALID_PASSWORD = '28P01';

/** Which configured role made the failed connection. */
export type DatabaseRole = 'owner' | 'app' | 'redirect' | 'api';

const roleVariables = {
  app: 'DATABASE_URL',
  redirect: 'REDIRECT_DATABASE_URL',
  api: 'API_DATABASE_URL',
} as const;

/**
 * Returns a setup hint for errors that are commonly hit locally, or `undefined` when there
 * is nothing helpful to add. `role` says which role connected: the owner role of the
 * operational scripts (`DATABASE_MIGRATION_URL`) or the app role (`DATABASE_URL`). Errors
 * wrapped by the query builder are unwrapped through their `cause`.
 */
export function connectionErrorHint(
  error: unknown,
  role: DatabaseRole = 'owner',
): string | undefined {
  if (sqlState(error) !== INVALID_PASSWORD) {
    return undefined;
  }
  if (role !== 'owner') {
    const variable = roleVariables[role];
    return (
      `The database rejected the ${role} role password from ${variable}. \`pnpm db:provision\` ` +
      `creates the role and sets its password from ${variable}, so run it again ` +
      `after recreating the local volume or changing ${variable}. See "Troubleshooting" ` +
      'in README.md.'
    );
  }
  return (
    'The database rejected the password. The postgres container sets the owner password ' +
    'only when its volume is first initialized, so a volume created with other ' +
    'credentials keeps the old password. Make POSTGRES_PASSWORD and the password in ' +
    'DATABASE_MIGRATION_URL match, then either change the password in the database ' +
    'or recreate the local volume (deletes all local data). See "Troubleshooting" in ' +
    'README.md.'
  );
}

/** The SQLSTATE of a PostgreSQL error, also when it is the `cause` of a wrapping error. */
function sqlState(error: unknown): string | undefined {
  let current = error;
  for (let depth = 0; depth < 5 && typeof current === 'object' && current !== null; depth++) {
    if ('code' in current && typeof current.code === 'string') {
      return current.code;
    }
    current = 'cause' in current ? current.cause : undefined;
  }
  return undefined;
}
