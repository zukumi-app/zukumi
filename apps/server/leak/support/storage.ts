import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { Database } from '../../src/database/database.ts';

export interface StoredRow {
  readonly table: string;
  /** All columns as the database prints them. Bytes are hexadecimal. */
  readonly text: string;
}

/** Every row of every table. */
export async function everythingStored(database: Database): Promise<StoredRow[]> {
  const { rows: tables } = await sql<{ name: string }>`
    select table_name as name from information_schema.tables where table_schema = 'public'
  `.execute(database);
  const contents = await Promise.all(
    tables.map(async ({ name }) => {
      const { rows } = await sql<{ text: string }>`
        select stored::text as text from ${sql.table(name)} as stored
      `.execute(database);
      return rows.map(({ text }) => ({ table: name, text }));
    }),
  );
  return contents.flat();
}

/** Begins a new file of the write-ahead log, so that what follows is in one file. */
export async function beginLog(database: Database): Promise<string> {
  await sql`select pg_switch_wal()`.execute(database);
  const { rows } = await sql<{ position: string }>`
    select pg_current_wal_insert_lsn()::text as position
  `.execute(database);
  return rows[0]?.position ?? '';
}

/** What the database has written to its log since then. */
export async function logSince(database: Database, start: string): Promise<Buffer> {
  // The end of the log is only on disk after a flush.
  await sql`select pg_switch_wal()`.execute(database);
  const { rows } = await sql<{ log: Buffer }>`
    select pg_read_binary_file('pg_wal/' || pg_walfile_name(${start}::pg_lsn)) as log
  `.execute(database);
  return rows[0]?.log ?? Buffer.alloc(0);
}

/** Forms in which an id can be stored: as text and as 16 bytes. */
export function formsOf(id: Id): Buffer[] {
  return [Buffer.from(id), Buffer.from(id.replaceAll('-', ''), 'hex')];
}
