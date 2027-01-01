import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { Database } from '../database/database.ts';
import type { BoardFiles } from './board-files.ts';
import { eraseFiles, ownersOfFiles } from './erase-files.ts';
import { forEach, type Erased } from './for-each.ts';

/** Files come before the row of their owner, up to an hour. Waiting longer costs nothing. */
const waitMs = 24 * 60 * 60_000;

/**
 * Deletes the pictures of owners the database does not know, such as those a recovery has left. Keeps
 * everything as long as the database from before a recovery is there, because it may still need them.
 * Without a single known owner, something else is wrong, so nothing goes either.
 */
export async function eraseOwnerlessFiles(
  database: Database,
  files: BoardFiles,
  now: Date,
): Promise<Erased> {
  if (await hasDatabaseFromBefore(database)) return { count: 0, failures: [] };
  // Listed before the owners are read, so that the owner of a directory is known if there is one.
  const directories = await files.unchangedSince(new Date(now.getTime() - waitMs));
  if (directories.length === 0) return { count: 0, failures: [] };
  const owners = await readOwners(database);
  if (owners.size === 0) {
    return { count: 0, failures: [new Error('There are pictures, but nothing that owns any')] };
  }
  const ownerless = directories.filter((id) => !owners.has(id));
  return forEach(ownerless, async (id) => ((await eraseFiles(database, files, id)) ? 1 : 0));
}

async function readOwners(database: Database): Promise<Set<Id>> {
  const owners = new Set<Id>();
  for (const table of ownersOfFiles) {
    for (const { id } of await database.selectFrom(table).select('id').execute()) owners.add(id);
  }
  return owners;
}

/** A recovery keeps it under the name of the present one, with the time at the end. */
async function hasDatabaseFromBefore(database: Database): Promise<boolean> {
  const { rows } = await sql`
    select from pg_database where starts_with(datname, current_database() || '_before_') limit 1
  `.execute(database);
  return rows.length > 0;
}
