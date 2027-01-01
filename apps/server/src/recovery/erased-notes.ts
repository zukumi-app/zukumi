import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { Database } from '../database/database.ts';

/** What was deleted for good after a reveal can still be a hidden note in the backup. */
export async function emptyErasedNotes(
  database: Database,
  board: Id,
  objects: readonly Id[],
): Promise<void> {
  await sql`
    update hidden_note set content = null
    where id = any(${objects}::uuid[]) and content is not null
      and round_id in (select id from round where board_id = ${board}::uuid)
  `.execute(database);
}

/**
 * Keeps every round of the backup from being revealed that still has notes. Nothing tells whether they
 * are what their authors wanted to show in the end, so somebody has to decide.
 */
export async function holdOpenRounds(database: Database): Promise<void> {
  await sql`
    update round set claimed_until = 'infinity'
    where shown_at is null
      and exists (select from hidden_note where round_id = round.id and content is not null)
  `.execute(database);
}

/** Rounds that wait for a decision, also from an earlier recovery. */
export async function heldRounds(
  database: Database,
): Promise<readonly { readonly id: Id; readonly board: Id }[]> {
  return database
    .selectFrom('round')
    .select(['id', 'board_id as board'])
    .where('shown_at', 'is', null)
    .where('claimed_until', '=', sql<Date>`'infinity'`)
    .execute();
}
