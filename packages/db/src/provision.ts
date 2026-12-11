import { Client } from 'pg';

/** Data access only: no DDL, no TRUNCATE, no ownership of any object. */
const TABLE_PRIVILEGES = 'SELECT, INSERT, UPDATE, DELETE';
const SEQUENCE_PRIVILEGES = 'USAGE, SELECT';

/**
 * Creates or updates the least-privilege role the apps connect with. User name and
 * password are taken from `appUrl`; the statements run as the owner role from `ownerUrl`.
 * Idempotent: safe to run on every deploy, also before or after migrations, because
 * default privileges cover tables that migrations create later.
 *
 * The owner role needs the CREATEROLE attribute (or superuser rights) for this.
 */
export async function provisionAppRole(ownerUrl: string, appUrl: string): Promise<void> {
  const app = new URL(appUrl);
  const owner = new URL(ownerUrl);
  const appRole = decodeURIComponent(app.username);
  const ownerRole = decodeURIComponent(owner.username);
  if (appRole === ownerRole) {
    throw new Error('DATABASE_URL must use a different role than DATABASE_MIGRATION_URL');
  }

  const client = new Client({ connectionString: ownerUrl, application_name: 'provision' });
  await client.connect();
  try {
    const role = client.escapeIdentifier(appRole);
    const ownerIdentifier = client.escapeIdentifier(ownerRole);
    const database = client.escapeIdentifier(decodeURIComponent(owner.pathname.slice(1)));
    const password = client.escapeLiteral(decodeURIComponent(app.password));

    await client.query('BEGIN');
    const existing = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [appRole]);
    // New roles get no special attributes by default. Changing attributes of an existing
    // role would need superuser rights, so they are verified below instead.
    await client.query(
      existing.rowCount === 0
        ? `CREATE ROLE ${role} LOGIN PASSWORD ${password}`
        : `ALTER ROLE ${role} WITH LOGIN PASSWORD ${password}`,
    );
    await assertNoElevatedAttributes(client, appRole);
    await client.query(`GRANT CONNECT ON DATABASE ${database} TO ${role}`);
    await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
    await client.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await client.query(`GRANT ${TABLE_PRIVILEGES} ON ALL TABLES IN SCHEMA public TO ${role}`);
    await client.query(`GRANT ${SEQUENCE_PRIVILEGES} ON ALL SEQUENCES IN SCHEMA public TO ${role}`);
    await client.query(
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${ownerIdentifier} IN SCHEMA public GRANT ${TABLE_PRIVILEGES} ON TABLES TO ${role}`,
    );
    await client.query(
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${ownerIdentifier} IN SCHEMA public GRANT ${SEQUENCE_PRIVILEGES} ON SEQUENCES TO ${role}`,
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

async function assertNoElevatedAttributes(client: Client, roleName: string): Promise<void> {
  const result = await client.query<{ elevated: boolean }>(
    `SELECT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls) AS elevated
       FROM pg_roles WHERE rolname = $1`,
    [roleName],
  );
  if (result.rows[0]?.elevated !== false) {
    throw new Error(`Role ${roleName} has elevated attributes; refusing to use it for the apps`);
  }
}
