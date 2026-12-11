/** PostgreSQL SQLSTATE for a rejected password (`invalid_password`). */
const INVALID_PASSWORD = '28P01';

/**
 * Returns a setup hint for errors that operational scripts commonly hit locally, or
 * `undefined` when there is nothing helpful to add.
 */
export function connectionErrorHint(error: unknown): string | undefined {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === INVALID_PASSWORD
  ) {
    return (
      'The database rejected the password. The postgres container sets the owner password ' +
      'only when its volume is first initialized, so a volume created with other ' +
      'credentials keeps the old password. Make POSTGRES_PASSWORD and the password in ' +
      'DATABASE_MIGRATION_URL match, then either change the password in the database ' +
      'or recreate the local volume (deletes all local data). See "Troubleshooting" in ' +
      'README.md.'
    );
  }
  return undefined;
}
