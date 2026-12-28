import type { Id } from '@zukumi/model';
import { sql, type RawBuilder } from 'kysely';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { OrderRefused, type DeletionOrder } from './deletion-order.ts';
import { eraseTraces } from './left-traces.ts';
import { releasePictures } from './unused-pictures.ts';

/** What an order names. A period can name the same. */
type ErasableObjects = Pick<DeletionOrder, 'board_id' | 'objects'>;

interface Erasable {
  readonly board: Id;
  readonly objects: readonly Id[];
}

/** Besides the entries, everything that is kept about an object and that no version needs. */
const tablesWithObjects = [
  'comment_thread',
  'removed_text',
  'board_text',
  'object_info',
  'deleted_object',
] as const;

/** Id of the object an operation is about. A new object is part of its operation. */
const objectOfOperation = sql<string>`
  case jsonb_typeof(operation -> 'object')
    when 'object' then operation #>> '{object,id}'
    else operation ->> 'object'
  end
`;

/**
 * Removes the objects from all versions. Rewriting them takes long, so the board is only locked
 * before that. The order stays open meanwhile, which hides the objects in versions not reached yet.
 */
export async function eraseFromVersions(database: Database, order: DeletionOrder): Promise<void> {
  const erasable = await database.transaction().execute(async (transaction) => {
    const found = await lockErasable(transaction, order);
    // From now on, no version of an older stand is added any more.
    if (found !== null) await forgetDeletions(transaction, found);
    return found;
  });
  if (erasable === null) return;

  const { board, objects } = erasable;
  const versions = await database
    .selectFrom('board_version')
    .select('id')
    .where('board_id', '=', board)
    .execute();
  for (const { id } of versions) {
    await sql`
      update board_version set objects = (
        select coalesce(jsonb_agg(object order by position), '[]'::jsonb)
        from jsonb_array_elements(objects) with ordinality as kept (object, position)
        where not (object ->> 'id' = any(${objects}::text[]))
      )
      where id = ${id}::uuid and exists (
        select from jsonb_array_elements(objects) as kept
        where kept ->> 'id' = any(${objects}::text[])
      )
    `.execute(database);
  }
}

/** Leaves nothing of the objects, because all versions have been cleaned before. */
export async function eraseEverywhere(
  transaction: DatabaseTransaction,
  order: DeletionOrder,
): Promise<void> {
  const erased = await eraseObjects(transaction, order);
  if (erased !== null) await eraseTraces(transaction, erased.board, erased.objects);
}

/**
 * Removes objects that were deleted before, together with everything they ever contained. The
 * deletion itself stays in the entries, so that an instance that is behind still learns of it.
 * Reactions and notes for presenting stay, because a version may bring the objects back. Returns
 * `null` if there is no such board any more.
 */
export async function eraseObjects(
  transaction: DatabaseTransaction,
  order: ErasableObjects,
): Promise<Erasable | null> {
  const erasable = await lockErasable(transaction, order);
  if (erasable === null) return null;
  const { board, objects } = erasable;

  await sql`
    update board_entry set operations = (
      select coalesce(jsonb_agg(operation order by position), '[]'::jsonb)
      from jsonb_array_elements(operations) with ordinality as step (operation, position)
      where operation ->> 'op' = 'delete' or not ${concerns(objects)}
    )
    where board_id = ${board}::uuid and ${hasContentOf(objects)}
  `.execute(transaction);
  // Before the deletions are gone, because both read them.
  await forgetDeletions(transaction, erasable);
  await releasePictures(transaction, board, objects);
  // Comments take their readers and the notifications about them along.
  for (const table of tablesWithObjects) {
    await transaction
      .deleteFrom(table)
      .where('board_id', '=', board)
      .where('object_id', '=', anyOf(objects))
      .execute();
  }
  return erasable;
}

/**
 * Checks that the objects may be deleted for good, and holds the board, so that nobody can bring one
 * back in the meantime. Returns `null` if everything the board contained has gone with it.
 */
async function lockErasable(
  transaction: DatabaseTransaction,
  { board_id: board, objects }: ErasableObjects,
): Promise<Erasable | null> {
  if (board === null || objects === null) throw new OrderRefused('incomplete');
  const locked = await transaction
    .selectFrom('board')
    .select('id')
    .where('id', '=', board)
    .forNoKeyUpdate()
    .executeTakeFirst();
  if (locked === undefined) return null;

  const deleted = await transaction
    .selectFrom('deleted_object')
    .select('object_id')
    .where('board_id', '=', board)
    .where('object_id', '=', anyOf(objects))
    .execute();
  if (deleted.length < new Set(objects).size) throw new OrderRefused('not_deleted');
  await checkSnapshot(transaction, board, objects);
  return { board, objects };
}

/** Tells browsers and versions with an older stand that something is missing here. */
async function forgetDeletions(
  transaction: DatabaseTransaction,
  { board, objects }: Erasable,
): Promise<void> {
  await sql`
    update board set forgotten_seq = greatest(forgotten_seq, (
      select max(seq) from deleted_object
      where board_id = ${board}::uuid and object_id = ${anyOf(objects)}
    ))
    where id = ${board}::uuid
  `.execute(transaction);
}

/** Only a snapshot without the objects makes the entries about them unnecessary. */
async function checkSnapshot(
  transaction: DatabaseTransaction,
  board: Id,
  objects: readonly Id[],
): Promise<void> {
  const snapshot = await transaction
    .selectFrom('board_snapshot')
    .select([
      'seq',
      sql<boolean>`exists (
        select from jsonb_array_elements(objects) as kept
        where kept ->> 'id' = any(${objects}::text[])
      )`.as('contains'),
    ])
    .where('board_id', '=', board)
    .executeTakeFirst();
  if (snapshot === undefined) throw new OrderRefused('snapshot_too_old');

  const newer = await transaction
    .selectFrom('board_entry')
    .select('seq')
    .where('board_id', '=', board)
    .where('seq', '>', snapshot.seq)
    .where(mentions(objects))
    .limit(1)
    .executeTakeFirst();
  if (newer !== undefined) throw new OrderRefused('snapshot_too_old');
  if (snapshot.contains) throw new OrderRefused('still_on_board');
}

function anyOf(ids: readonly Id[]): RawBuilder<Id> {
  return sql<Id>`any(${ids}::uuid[])`;
}

function concerns(objects: readonly Id[]): RawBuilder<boolean> {
  return sql<boolean>`(${objectOfOperation}) = any(${objects}::text[])`;
}

function mentions(objects: readonly Id[]): RawBuilder<boolean> {
  return sql<boolean>`exists (
    select from jsonb_array_elements(operations) as operation where ${concerns(objects)}
  )`;
}

function hasContentOf(objects: readonly Id[]): RawBuilder<boolean> {
  return sql<boolean>`exists (
    select from jsonb_array_elements(operations) as operation
    where operation ->> 'op' <> 'delete' and ${concerns(objects)}
  )`;
}
