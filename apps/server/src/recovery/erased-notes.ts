import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { Database } from '../database/database.ts';
import { formerIds } from '../document/document-store.ts';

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
 * Keeps a round from being revealed if one of its notes may be among the erased objects. Notes can get
 * new ids with the reveal, and nothing tells which one was which, so somebody has to decide. Returns
 * the round.
 */
export async function holdUncertainRound(
  database: Database,
  board: Id,
  objects: readonly Id[],
): Promise<Id | null> {
  const known = await formerIds(database, board, objects);
  const unknown = objects.filter((id) => !known.has(id));
  const { rows } = await sql<{ id: Id }>`
    update round set claimed_until = 'infinity'
    where board_id = ${board}::uuid and shown_at is null
      and exists (select from hidden_note where round_id = round.id and content is not null)
      and exists (
        select from unnest(${unknown}::uuid[]) as object
        where not exists (select from hidden_note where round_id = round.id and id = object)
      )
    returning id
  `.execute(database);
  return rows[0]?.id ?? null;
}
