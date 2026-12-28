import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import type { BoardCreate } from '@zukumi/model/service';
import type { Database } from '../database/database.ts';
import type { Session } from '../identity/sessions.ts';
import { setName } from '../search/board-texts.ts';
import { giveFullAccess, holdTeamOf, placeColumnsFor } from './place-columns.ts';

interface NewBoard {
  readonly key: Id;
  readonly board: BoardCreate;
  /** Any new one if nothing is said. */
  readonly id?: Id;
}

/**
 * The same key creates one board only, so that a request can be repeated safely. Returns `null` if
 * the board exists already. Needs a transaction, because it may be written in several steps.
 */
export async function insertBoard(
  database: Database,
  { person, organization }: Pick<Session, 'person' | 'organization'>,
  { key, board, id = randomUUID() }: NewBoard,
): Promise<Id | null> {
  const { name, language, place } = board;
  await holdTeamOf(database, place);
  const columns = await placeColumnsFor(database, person.id, place);
  const created = await database
    .insertInto('board')
    .values({
      id,
      organization_id: organization,
      created_by: person.id,
      ...columns,
      name,
      language,
      epoch: randomUUID(),
      creation_key: key,
    })
    .onConflict((conflict) => conflict.columns(['created_by', 'creation_key']).doNothing())
    .returning('id')
    .executeTakeFirst();
  if (created === undefined) return null;
  if (columns.team_id !== null) await giveFullAccess(database, created.id, person.id);
  await setName(database, created.id, name);
  return created.id;
}

/** The board this person has created with the key, or `null`. */
export async function createdBoard(database: Database, person: Id, key: Id): Promise<Id | null> {
  const board = await database
    .selectFrom('board')
    .select('id')
    .where('created_by', '=', person)
    .where('creation_key', '=', key)
    .executeTakeFirst();
  return board?.id ?? null;
}
