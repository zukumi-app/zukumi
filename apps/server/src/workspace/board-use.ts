import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { Database } from '../database/database.ts';

/** Keeps the board from going to the trash as unused. Writes once a month only. */
export async function noteUse(database: Database, board: Id, now: Date): Promise<void> {
  const month = sql<string>`date_trunc('month', ${now}::timestamptz at time zone 'UTC')::date`;
  await database
    .updateTable('board')
    .set({ last_used_month: month })
    .where('id', '=', board)
    .where('last_used_month', 'is distinct from', month)
    .execute();
}
