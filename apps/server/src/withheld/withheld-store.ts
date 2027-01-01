import {
  picturesIn,
  type BoardObject,
  type Id,
  type Seq,
  type Withheld as StoredContents,
} from '@zukumi/model';
import { sql, type RawBuilder, type Selectable } from 'kysely';
import type { Database } from '../database/database.ts';
import type { WithheldTables } from './tables.ts';

export type StoredPart = Pick<
  Selectable<WithheldTables['withheld_part']>,
  'id' | 'type' | 'hidden_by' | 'detached'
>;

export interface NewPart extends StoredContents {
  readonly secretPictures: readonly Id[];
  readonly id: Id;
  readonly type: 'frame' | 'object';
  readonly hiddenBy: Id;
  readonly seq: Seq;
}

/** Needs the lock of the board. One parameter for all objects, because their number is not limited. */
export async function insertPart(
  transaction: Database,
  board: Id,
  { id, type, hiddenBy, seq, objects, detached, secretPictures: pictures }: NewPart,
): Promise<void> {
  await transaction
    .insertInto('withheld_part')
    .values({
      board_id: board,
      id,
      type,
      hidden_by: hiddenBy,
      seq,
      detached: JSON.stringify(detached),
      secret_pictures: [...pictures],
    })
    .execute();
  await sql`
    insert into withheld_object (board_id, object_id, part_id, object)
    select ${board}::uuid, (object ->> 'id')::uuid, ${id}::uuid, object
    from jsonb_array_elements(${JSON.stringify(objects)}::jsonb) as object
  `.execute(transaction);
  // Texts of removed entries belong to their objects, so they go the same way.
  await sql`
    with moved as (
      delete from removed_text using withheld_object as hidden
      where hidden.board_id = ${board}::uuid and hidden.part_id = ${id}::uuid
        and removed_text.board_id = hidden.board_id and removed_text.object_id = hidden.object_id
      returning removed_text.*
    )
    insert into withheld_text (board_id, object_id, field, text, removed_at)
    select board_id, object_id, field, text, removed_at from moved
  `.execute(transaction);
}

/** Together with its objects. The texts of removed entries go back to where they were. */
export async function deletePart(transaction: Database, board: Id, id: Id): Promise<void> {
  await sql`
    insert into removed_text (board_id, object_id, field, text, removed_at)
    select board_id, object_id, field, text, removed_at
    from withheld_text join withheld_object using (board_id, object_id)
    where board_id = ${board}::uuid and part_id = ${id}::uuid
  `.execute(transaction);
  await transaction
    .deleteFrom('withheld_part')
    .where('board_id', '=', board)
    .where('id', '=', id)
    .execute();
}

/** The latest first, so a frame comes before those that were hidden in it already. */
export async function partsOf(database: Database, board: Id): Promise<StoredPart[]> {
  return database
    .selectFrom('withheld_part')
    .select(['id', 'type', 'hidden_by', 'detached'])
    .where('board_id', '=', board)
    .orderBy('seq', 'desc')
    .orderBy('id')
    .execute();
}

export async function objectsOf(database: Database, board: Id, part: Id): Promise<BoardObject[]> {
  const rows = await database
    .selectFrom('withheld_object')
    .select('object')
    .where('board_id', '=', board)
    .where('part_id', '=', part)
    .orderBy('object_id')
    .execute();
  return rows.map(({ object }) => object);
}

/** The objects of all these parts at once. */
export async function objectsByPart(
  database: Database,
  board: Id,
  parts: readonly Id[],
): Promise<ReadonlyMap<Id, readonly BoardObject[]>> {
  const rows = await database
    .selectFrom('withheld_object')
    .select(['part_id as part', 'object'])
    .where('board_id', '=', board)
    .where('part_id', '=', sql<Id>`any(${parts}::uuid[])`)
    .orderBy('object_id')
    .execute();
  return new Map(
    [...Map.groupBy(rows, ({ part }) => part)].map(([part, inPart]) => [
      part,
      inPart.map(({ object }) => object),
    ]),
  );
}

export async function withheldIds(database: Database, board: Id): Promise<Set<Id>> {
  const rows = await database
    .selectFrom('withheld_object')
    .select('object_id as id')
    .where('board_id', '=', board)
    .execute();
  return new Set(rows.map(({ id }) => id));
}

/** Everything that is hidden on the board, and the frames that are empty because of it. */
export async function hiddenIds(database: Database, board: Id): Promise<Set<Id>> {
  const { rows } = await sql<{ id: Id }>`
    select object_id as id from withheld_object where board_id = ${board}::uuid
    union
    select id from withheld_part where board_id = ${board}::uuid and type = 'frame'
  `.execute(database);
  return new Set(rows.map(({ id }) => id));
}

/** The same for one row of a query, by the columns that name the board and the object. */
export function isHidden(boardColumn: string, objectColumn: string): RawBuilder<boolean> {
  const [board, object] = [sql.ref(boardColumn), sql.ref(objectColumn)];
  return sql<boolean>`(
    exists (select from withheld_object where board_id = ${board} and object_id = ${object})
    or exists (
      select from withheld_part where board_id = ${board} and id = ${object} and type = 'frame'
    )
  )`;
}

/** Those of the deleted objects that were part of something hidden or tied to it. */
export async function deletedAmongHidden(
  database: Database,
  board: Id,
  ids: readonly Id[],
): Promise<Set<Id>> {
  const hidden = await hiddenIds(database, board);
  if (hidden.size === 0) return new Set();
  const { rows } = await sql<{ id: Id }>`
    with recursive tied (id) as (
      select unnest(${[...hidden]}::uuid[])
      union
      select object_id from deleted_object join tied on tied.id::text in (
        object #>> '{props,parent}', object #>> '{props,branch}',
        object #>> '{props,start,object}', object #>> '{props,end,object}'
      )
      where board_id = ${board}::uuid
    )
    select id from tied where id = any(${ids}::uuid[])
  `.execute(database);
  return new Set(rows.map(({ id }) => id));
}

/** Those of the deleted objects that nobody may see, because of what is hidden right now. */
export async function hiddenAmongDeleted(
  database: Database,
  board: Id,
  objects: readonly BoardObject[],
): Promise<Set<Id>> {
  // What it was tied to may have been deleted in another step.
  const ids = objects.map(({ id }) => id);
  return new Set([
    ...(await hiddenFor(database, board, objects)),
    ...(await deletedAmongHidden(database, board, ids)),
  ]);
}

/** Those of the ids that belong to something hidden. */
export async function withheldAmong(
  database: Database,
  board: Id,
  ids: readonly Id[],
): Promise<Set<Id>> {
  if (ids.length === 0) return new Set();
  const rows = await database
    .selectFrom('withheld_object')
    .select('object_id as id')
    .where('board_id', '=', board)
    .where('object_id', '=', sql<Id>`any(${ids}::uuid[])`)
    .execute();
  return new Set(rows.map(({ id }) => id));
}

/** Whether the frame itself or what is in it is hidden. Needs the lock of the board. */
export async function isFrameHidden(transaction: Database, board: Id, frame: Id): Promise<boolean> {
  const part = await transaction
    .selectFrom('withheld_part')
    .select('id')
    .where('board_id', '=', board)
    .where('id', '=', frame)
    .executeTakeFirst();
  return part !== undefined || (await withheldAmong(transaction, board, [frame])).has(frame);
}

/** Those of the objects that were hidden on their own. */
export async function hiddenObjects(
  database: Database,
  board: Id,
  objects: readonly Id[],
): Promise<Set<Id>> {
  if (objects.length === 0) return new Set();
  const rows = await database
    .selectFrom('withheld_part')
    .select('id')
    .where('board_id', '=', board)
    .where('type', '=', 'object')
    .where('id', 'in', objects)
    .execute();
  return new Set(rows.map(({ id }) => id));
}

export async function secretPictures(database: Database, board: Id): Promise<Set<Id>> {
  const rows = await database
    .selectFrom('withheld_part')
    .select('secret_pictures as pictures')
    .where('board_id', '=', board)
    .execute();
  return new Set(rows.flatMap(({ pictures }) => pictures));
}

/** Those of the objects that show a picture only something hidden shows now. They would stay empty. */
export async function emptyAmong(
  database: Database,
  board: Id,
  objects: readonly BoardObject[],
): Promise<Set<Id>> {
  const secret = await secretPictures(database, board);
  const empty = objects.filter((object) => picturesIn(object).some((id) => secret.has(id)));
  return new Set(empty.map(({ id }) => id));
}

/** Pictures of these objects that only something hidden shows now, although the objects are not hidden. */
export async function secretPicturesOf(
  database: Database,
  board: Id,
  objects: readonly BoardObject[],
): Promise<Set<Id>> {
  const secret = await secretPictures(database, board);
  if (secret.size === 0) return new Set();
  const hidden = await hiddenIds(database, board);
  const open = objects.filter(({ id }) => !hidden.has(id));
  return new Set(open.flatMap(picturesIn).filter((id) => secret.has(id)));
}

/** Everything hidden, and what of the objects would stay empty because of it. */
export async function hiddenFor(
  database: Database,
  board: Id,
  objects: readonly BoardObject[],
): Promise<Set<Id>> {
  const hidden = await hiddenIds(database, board);
  return new Set([...hidden, ...(await emptyAmong(database, board, objects))]);
}

/** People who have hidden something that shows the picture. */
export async function hidersOf(database: Database, board: Id, picture: Id): Promise<Id[]> {
  const rows = await database
    .selectFrom('withheld_object as object')
    .innerJoin('withheld_part as part', (join) =>
      join.onRef('part.board_id', '=', 'object.board_id').onRef('part.id', '=', 'object.part_id'),
    )
    .select('part.hidden_by as hiddenBy')
    .distinct()
    .where('object.board_id', '=', board)
    .where(sql<Id>`object.object #>> '{props,media}'`, '=', picture)
    .execute();
  return rows.map(({ hiddenBy }) => hiddenBy);
}
