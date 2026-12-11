import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { runMigrations } from '../src/migrate.ts';
import { provisionAppRole } from '../src/provision.ts';

const { ownerUrl, appUrl } = inject('databaseUrls');

async function connect(url: string): Promise<Client> {
  const client = new Client({ connectionString: url });
  await client.connect();
  return client;
}

describe('migrations', () => {
  it('install the citext extension', async () => {
    const owner = await connect(ownerUrl);
    try {
      const result = await owner.query("SELECT 1 FROM pg_extension WHERE extname = 'citext'");
      expect(result.rowCount).toBe(1);
    } finally {
      await owner.end();
    }
  });

  it('are idempotent and safe to run concurrently', async () => {
    await expect(Promise.all([runMigrations(ownerUrl), runMigrations(ownerUrl)])).resolves.toEqual([
      undefined,
      undefined,
    ]);
  });
});

describe('app role', () => {
  let owner: Client;
  let app: Client;

  beforeAll(async () => {
    owner = await connect(ownerUrl);
    // A table created by the owner after provisioning, like a future migration would.
    await owner.query(
      'CREATE TABLE privilege_probe (id integer GENERATED ALWAYS AS IDENTITY, note text)',
    );
    app = await connect(appUrl);
  });

  afterAll(async () => {
    await app.end();
    await owner.query('DROP TABLE privilege_probe');
    await owner.end();
  });

  it('can read and write data in tables created by migrations', async () => {
    await app.query("INSERT INTO privilege_probe (note) VALUES ('ok')");
    const result = await app.query<{ note: string }>('SELECT note FROM privilege_probe');
    expect(result.rows).toEqual([{ note: 'ok' }]);
    await app.query('DELETE FROM privilege_probe');
  });

  it.each([
    ['create tables', 'CREATE TABLE intruder (id integer)'],
    ['drop tables', 'DROP TABLE privilege_probe'],
    ['alter tables', 'ALTER TABLE privilege_probe ADD COLUMN x text'],
    ['truncate tables', 'TRUNCATE privilege_probe'],
    ['read the migration history', 'SELECT * FROM drizzle.__drizzle_migrations'],
  ])('cannot %s', async (_label, statement) => {
    await expect(app.query(statement)).rejects.toThrow(/permission denied|must be owner/);
  });

  it('refuses to provision a role with elevated attributes', async () => {
    const role = owner.escapeIdentifier(new URL(appUrl).username);
    await owner.query(`ALTER ROLE ${role} CREATEDB`);
    try {
      await expect(provisionAppRole(ownerUrl, appUrl)).rejects.toThrow(/elevated attributes/);
    } finally {
      await owner.query(`ALTER ROLE ${role} NOCREATEDB`);
    }
    await expect(provisionAppRole(ownerUrl, appUrl)).resolves.toBeUndefined();
  });

  it('is not a superuser', async () => {
    const result = await app.query<{ rolsuper: boolean }>(
      'SELECT rolsuper FROM pg_roles WHERE rolname = current_user',
    );
    expect(result.rows).toEqual([{ rolsuper: false }]);
  });
});
