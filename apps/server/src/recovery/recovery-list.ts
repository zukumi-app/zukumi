import { mkdir, open, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sql } from 'kysely';
import { z } from 'zod';
import { namesIn } from '../backup/backup-set.ts';
import type { Database } from '../database/database.ts';

const recordsAtOnce = 1000;

const valuesSchema = z.record(z.string(), z.unknown());
const recordSchema = z.object({
  id: z.number().int(),
  at: z.iso.datetime(),
  source: z.string(),
  key: valuesSchema,
  /** `null`: the row is gone. */
  change: valuesSchema.nullable(),
});

/** Something that was deleted, withdrawn or given. Ids, times and codes only. */
export type RecoveryRecord = z.infer<typeof recordSchema>;

/**
 * Moves what waits in the database to the list outside of it. The rows go only when the list is safely
 * stored. If that fails in between, some records are in the list twice, which does no harm.
 */
export async function moveRecords(
  database: Database,
  directory: string,
  now: Date,
): Promise<number> {
  let total = 0;
  let moved: number;
  do {
    moved = await database.transaction().execute(async (transaction) => {
      const { rows } = await sql<RecoveryRecord>`
        with moved as (
          delete from recovery_record where id in (
            select id from recovery_record order by id limit ${recordsAtOnce}
          )
          returning *
        )
        select id, to_char(happened_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at,
          source, key, change
        from moved order by id
      `.execute(transaction);
      if (rows.length > 0) await append(directory, rows, now);
      return rows.length;
    });
    total += moved;
  } while (moved >= recordsAtOnce);
  return total;
}

async function append(
  directory: string,
  records: readonly RecoveryRecord[],
  now: Date,
): Promise<void> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = await open(join(directory, `${now.toISOString().slice(0, 10)}.jsonl`), 'a', 0o600);
  try {
    // Starts a new line, because an interruption may have left half of one.
    await file.writeFile(`\n${records.map((record) => JSON.stringify(record)).join('\n')}\n`);
    await file.sync();
  } finally {
    await file.close();
  }
}

export interface RecoveryList {
  readonly records: readonly RecoveryRecord[];
  /** Lines nobody can read. The rest of an interruption, or a damaged file. */
  readonly damaged: number;
}

/** Everything from the given moment on, in the order it happened. */
export async function readRecords(directory: string, from: Date): Promise<RecoveryList> {
  const records: RecoveryRecord[] = [];
  let damaged = 0;
  for (const name of (await namesIn(directory)).toSorted()) {
    if (!name.endsWith('.jsonl')) continue;
    for (const line of (await readFile(join(directory, name), 'utf8')).split('\n')) {
      if (line === '') continue;
      const record = parse(line);
      if (record === null) damaged += 1;
      else if (new Date(record.at) >= from) records.push(record);
    }
  }
  return { records: records.toSorted(byTime), damaged };
}

/** Ids start anew after a recovery, times do not. */
function byTime(a: RecoveryRecord, b: RecoveryRecord): number {
  if (a.at === b.at) return a.id - b.id;
  return a.at < b.at ? -1 : 1;
}

function parse(line: string): RecoveryRecord | null {
  try {
    return recordSchema.parse(JSON.parse(line));
  } catch {
    return null;
  }
}
