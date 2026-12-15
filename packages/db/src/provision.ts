import { Client } from 'pg';

/** Data access only: no DDL, no TRUNCATE, no ownership of any object. */
const TABLE_PRIVILEGES = 'SELECT, INSERT, UPDATE, DELETE';
const SEQUENCE_PRIVILEGES = 'USAGE, SELECT';

/**
 * Columns of `links` the redirect service may read: what it needs to redirect, and nothing
 * about the owner (`user_id`) or the title.
 */
const REDIRECT_LINK_COLUMNS = [
  'id',
  'code',
  'target_url',
  'status',
  'expires_at',
  'blocked_at',
] as const;

/** Columns of `clicks` the redirect service may write. `id` is generated. */
const REDIRECT_CLICK_COLUMNS = [
  'link_id',
  'clicked_at',
  'referrer_host',
  'country',
  'device_type',
  'browser',
  'os',
  'visitor_hash',
] as const;

/**
 * What the API role may do, per table: whole-table privileges, or privileges on single
 * columns. The digests of sessions and tokens, password hashes, mails and everything else
 * stay out of reach.
 */
const API_GRANTS: readonly { readonly table: string; readonly privileges: readonly string[] }[] = [
  // The account behind a key: no password hash.
  {
    table: 'users',
    privileges: ['SELECT (id, email, username, role, email_verified_at)'],
  },
  // Looking up a key by its digest and noting its last use: no name, no visible part.
  {
    table: 'api_keys',
    privileges: [
      'SELECT (id, user_id, key_hash, scopes, last_used_at, revoked_at)',
      'UPDATE (last_used_at)',
    ],
  },
  // Creating, changing and deleting own links (the services check the owner). INSERT names
  // every column, as the query builder writes `DEFAULT` for the ones it leaves out. Code
  // and owner of a link never change, so UPDATE leaves them out.
  {
    table: 'links',
    privileges: [
      'SELECT',
      'INSERT',
      'UPDATE (target_url, title, status, expires_at, updated_at)',
      'DELETE',
    ],
  },
  // Codes of deleted links are never given out again; they are never changed or removed.
  { table: 'retired_codes', privileges: ['SELECT', 'INSERT'] },
  { table: 'clicks', privileges: ['SELECT'] },
  { table: 'link_daily_stats', privileges: ['SELECT'] },
  { table: 'link_daily_breakdowns', privileges: ['SELECT'] },
  // Whether a target is blocked: the listed domains, not who listed them or why.
  { table: 'blocked_domains', privileges: ['SELECT (domain)'] },
];

/**
 * Creates or updates the least-privilege role the web app connects with. User name and password are taken from `appUrl`; the statements run as the owner
 * role from `ownerUrl`. Idempotent: safe to run on every deploy, also before or after
 * migrations, because default privileges cover tables that migrations create later.
 *
 * The owner role needs the CREATEROLE attribute (or superuser rights) for this.
 */
export async function provisionAppRole(ownerUrl: string, appUrl: string): Promise<void> {
  await provisionRole(ownerUrl, appUrl, async (client, role, owner) => {
    await client.query(`GRANT ${TABLE_PRIVILEGES} ON ALL TABLES IN SCHEMA public TO ${role}`);
    await client.query(`GRANT ${SEQUENCE_PRIVILEGES} ON ALL SEQUENCES IN SCHEMA public TO ${role}`);
    await client.query(
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${owner} IN SCHEMA public GRANT ${TABLE_PRIVILEGES} ON TABLES TO ${role}`,
    );
    await client.query(
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${owner} IN SCHEMA public GRANT ${SEQUENCE_PRIVILEGES} ON SEQUENCES TO ${role}`,
    );
  });
}

/**
 * Creates or updates the role of the redirect service, which may only read the redirect
 * columns of `links` and the listed domains, and insert clicks (no reading, changing or
 * deleting them). Every other privilege is revoked first, so the role has exactly these
 * rights after each run. Run it after the migrations: it grants on existing tables only.
 */
export async function provisionRedirectRole(ownerUrl: string, redirectUrl: string): Promise<void> {
  await provisionRole(ownerUrl, redirectUrl, async (client, role) => {
    const tables = await client.query<{ ready: boolean }>(
      `SELECT to_regclass('public.links') IS NOT NULL AND to_regclass('public.clicks') IS NOT NULL
          AND to_regclass('public.blocked_domains') IS NOT NULL AS ready`,
    );
    if (tables.rows[0]?.ready !== true) {
      throw new Error('The redirect tables do not exist yet: run the migrations first');
    }
    await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${role}`);
    await client.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${role}`);
    const columns = REDIRECT_LINK_COLUMNS.map((column) => client.escapeIdentifier(column));
    await client.query(`GRANT SELECT (${columns.join(', ')}) ON links TO ${role}`);
    const clickColumns = REDIRECT_CLICK_COLUMNS.map((column) => client.escapeIdentifier(column));
    await client.query(`GRANT INSERT (${clickColumns.join(', ')}) ON clicks TO ${role}`);
    // The listed domains, kept in memory; not who listed them or why.
    await client.query(`GRANT SELECT (domain) ON blocked_domains TO ${role}`);
  });
}

/**
 * Creates or updates the role of the API, which may only read the account and key columns
 * it needs to check a key, note its last use, manage links and read their statistics. Like
 * the redirect role, every other privilege is revoked first, and it runs after the
 * migrations.
 */
export async function provisionApiRole(ownerUrl: string, apiUrl: string): Promise<void> {
  await provisionRole(ownerUrl, apiUrl, async (client, role) => {
    const tables = API_GRANTS.map(({ table }) => table);
    const missing = await client.query<{ table: string }>(
      "SELECT name AS table FROM unnest($1::text[]) AS name WHERE to_regclass('public.' || name) IS NULL",
      [tables],
    );
    if (missing.rows.length > 0) {
      throw new Error('The API tables do not exist yet: run the migrations first');
    }
    await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${role}`);
    await client.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${role}`);
    for (const { table, privileges } of API_GRANTS) {
      await client.query(
        `GRANT ${privileges.join(', ')} ON ${client.escapeIdentifier(table)} TO ${role}`,
      );
    }
  });
}

type GrantPrivileges = (client: Client, role: string, owner: string) => Promise<void>;

/** The shared part: the login role itself, its connection rights and the checks. */
async function provisionRole(
  ownerUrl: string,
  roleUrl: string,
  grant: GrantPrivileges,
): Promise<void> {
  const target = new URL(roleUrl);
  const owner = new URL(ownerUrl);
  const roleName = decodeURIComponent(target.username);
  const ownerRole = decodeURIComponent(owner.username);
  if (roleName === ownerRole) {
    throw new Error('The app roles must use a different role than DATABASE_MIGRATION_URL');
  }

  const client = new Client({ connectionString: ownerUrl, application_name: 'provision' });
  await client.connect();
  try {
    const role = client.escapeIdentifier(roleName);
    const ownerIdentifier = client.escapeIdentifier(ownerRole);
    const database = client.escapeIdentifier(decodeURIComponent(owner.pathname.slice(1)));
    const password = client.escapeLiteral(decodeURIComponent(target.password));

    await client.query('BEGIN');
    // Two runs at once (several deploy hosts, parallel tests) would both update the same
    // catalog rows, e.g. the privileges of the database, and one fails with "tuple
    // concurrently updated". The lock makes them run one after another.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('db:provision'))");
    const existing = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [roleName]);
    // New roles get no special attributes by default. Changing attributes of an existing
    // role would need superuser rights, so they are verified below instead.
    await client.query(
      existing.rowCount === 0
        ? `CREATE ROLE ${role} LOGIN PASSWORD ${password}`
        : `ALTER ROLE ${role} WITH LOGIN PASSWORD ${password}`,
    );
    await assertNoElevatedAttributes(client, roleName);
    await client.query(`GRANT CONNECT ON DATABASE ${database} TO ${role}`);
    await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
    await client.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await grant(client, role, ownerIdentifier);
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
