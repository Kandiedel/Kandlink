import { defineConfig } from 'drizzle-kit';

// Only `drizzle-kit generate` is used; it compares the schema with the migration
// snapshots and needs no database connection. Migrations are applied by scripts/migrate.ts.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  casing: 'snake_case',
  strict: true,
  verbose: true,
});
