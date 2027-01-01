import { sql } from 'kysely';
import { Migrator } from 'kysely/migration';
import type { Database } from './database.ts';
import type { Migrations } from './migrations.ts';

export async function migrate(database: Database, migrations: Migrations): Promise<string[]> {
  const { error, results = [] } = await createMigrator(database, migrations).migrateToLatest();
  if (error !== undefined) throw new Error('Migration failed', { cause: error });
  return results.map(({ migrationName }) => migrationName);
}

/** One small query, because somebody asks every second. Fails if nothing was ever migrated. */
export async function isMigrated(database: Database, migrations: Migrations): Promise<boolean> {
  const { rows } = await sql<{ name: string }>`select name from kysely_migration`.execute(database);
  const applied = new Set(rows.map(({ name }) => name));
  return Object.keys(migrations).every((name) => applied.has(name));
}

function createMigrator(database: Database, migrations: Migrations): Migrator {
  return new Migrator({
    db: database,
    provider: { getMigrations: () => Promise.resolve({ ...migrations }) },
    // Several areas add migrations side by side, so a lower number may arrive after a higher one.
    allowUnorderedMigrations: true,
  });
}
