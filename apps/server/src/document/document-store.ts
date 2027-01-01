import {
  acceptedResult,
  completeObject,
  type AcceptedResult,
  type BoardObject,
  type BoardState,
  type Entry,
  type EntryOperation,
  type Id,
  type Seq,
  type TextField,
} from '@zukumi/model';
import { followEntries } from '@zukumi/model/text';
import {
  sql,
  type Expression,
  type ExpressionBuilder,
  type RawBuilder,
  type Selectable,
  type SqlBool,
} from 'kysely';
import type { Database, Tables } from '../database/database.ts';
import { hideOutdated, indexObjects } from '../search/board-texts.ts';
import { deletedAmongHidden, emptyAmong, secretPictures } from '../withheld/withheld-store.ts';
import { HeldChanges } from './held-changes.ts';
import type { DocumentTables } from './tables.ts';

export interface LoadedBoard {
  readonly state: BoardState;
  /** Numbers of the entries that deleted objects, by object. */
  readonly deleted: ReadonlyMap<Id, Seq>;
  /** Deletions up to this number may be missing in the list. */
  readonly forgottenSeq: Seq;
  readonly snapshotSeq: Seq;
  readonly held: HeldChanges;
}

export interface SavedTransaction {
  readonly entry: Entry;
  readonly result: AcceptedResult;
}

/** Reads the board as it is now, or `null` if there is none. */
export function loadBoard(database: Database, board: Id): Promise<LoadedBoard | null> {
  return database
    .transaction()
    .setIsolationLevel('repeatable read')
    .setAccessMode('read only')
    .execute((transaction) => readBoard(transaction, board));
}

/** The same inside a transaction that sees one moment only. */
export async function readBoard(transaction: Database, board: Id): Promise<LoadedBoard | null> {
  const row = await transaction
    .selectFrom('board')
    .leftJoin('board_snapshot as snapshot', 'snapshot.board_id', 'board.id')
    .select(['board.epoch', 'board.forgotten_seq', 'snapshot.seq', 'snapshot.objects'])
    .where('board.id', '=', board)
    .executeTakeFirst();
  if (row === undefined) return null;

  const snapshotSeq = row.seq ?? 0;
  const objects = new Map((row.objects ?? []).map((object) => [object.id, completeObject(object)]));
  const entries = await entriesAfter(transaction, board, snapshotSeq);
  const deleted = await transaction
    .selectFrom('deleted_object')
    .select(['object_id', 'seq'])
    .where('board_id', '=', board)
    // Those of a frame reach no browser, because an older stand has to load the board again.
    .unionAll(
      transaction
        .selectFrom('withheld_object as object')
        .innerJoin('withheld_part as part', (join) =>
          join
            .onRef('part.board_id', '=', 'object.board_id')
            .onRef('part.id', '=', 'object.part_id'),
        )
        .select(['object.object_id', 'part.seq'])
        .where('part.board_id', '=', board),
    )
    .execute();
  return {
    state: followEntries({ epoch: row.epoch, seq: snapshotSeq, objects }, entries),
    deleted: new Map(deleted.map(({ object_id, seq }) => [object_id, seq])),
    forgottenSeq: row.forgotten_seq,
    snapshotSeq,
    // Snapshots never contain anything that is still held back.
    held: new HeldChanges(entries),
  };
}

export async function entriesAfter(database: Database, board: Id, seq: Seq): Promise<Entry[]> {
  const rows = await database
    .selectFrom('board_entry')
    .select(['seq', 'transaction_id', 'operations', 'shown_at'])
    .where('board_id', '=', board)
    .where('seq', '>', seq)
    .orderBy('seq')
    .execute();
  return rows.map(entryOf);
}

function entryOf(
  row: Pick<
    Selectable<DocumentTables['board_entry']>,
    'seq' | 'transaction_id' | 'operations' | 'shown_at'
  >,
): Entry {
  const { seq, transaction_id: transaction, operations, shown_at: shownAt } = row;
  const entry = { seq, transaction, operations: operations.map(complete) };
  return shownAt === null ? entry : { ...entry, shownAt: shownAt.toISOString() };
}

/** Objects may have been saved before some of their properties existed. */
function complete(operation: EntryOperation): EntryOperation {
  switch (operation.op) {
    case 'create':
    case 'replace':
      return { ...operation, object: completeObject(operation.object) };
    case 'convert':
      return completeObject(operation);
    case 'arrange':
    case 'delete':
    case 'set':
    case 'text':
      return operation;
  }
}

/** Locks the board for one writer and returns the number of its last entry. */
export async function lockBoard(transaction: Database, board: Id): Promise<Seq> {
  const { seq } = await transaction
    .selectFrom('board')
    .select('seq')
    .where('id', '=', board)
    // Leaves room for rows that only refer to the board, such as snapshots and visits.
    .forNoKeyUpdate()
    .executeTakeFirstOrThrow();
  return seq;
}

/** Those of the transactions that were saved before, with their first result. */
export async function savedTransactions(
  database: Database,
  board: Id,
  ids: readonly Id[],
): Promise<Map<Id, SavedTransaction>> {
  const rows = await database
    .selectFrom('board_entry')
    .select(['seq', 'transaction_id', 'operations', 'shown_at', 'overruled'])
    .where('board_id', '=', board)
    .where('transaction_id', '=', anyOf(ids))
    .execute();
  return new Map(
    rows.map(({ overruled, ...row }) => {
      const entry = entryOf(row);
      return [entry.transaction, { entry, result: acceptedResult(entry, overruled) }];
    }),
  );
}

/** Somebody has ordered to delete the object for good, so nobody can bring it back. */
export function isBeingErased(
  builder: ExpressionBuilder<Tables, 'deleted_object'>,
): Expression<SqlBool> {
  return builder.exists(
    builder
      .selectFrom('deletion_order')
      .select('deletion_order.id')
      .whereRef('deletion_order.board_id', '=', 'deleted_object.board_id')
      .where('deletion_order.finished_at', 'is', null)
      .where(sql<boolean>`deleted_object.object_id = any(deletion_order.objects)`),
  );
}

/** Those of the ids whose objects have left the board, deleted or hidden. Nobody can use them again. */
export async function formerIds(
  database: Database,
  board: Id,
  ids: readonly Id[],
): Promise<Set<Id>> {
  if (ids.length === 0) return new Set();
  const { rows } = await sql<{ id: Id }>`
    select object_id as id from deleted_object
    where board_id = ${board}::uuid and object_id = ${anyOf(ids)}
    union
    select object_id from withheld_object
    where board_id = ${board}::uuid and object_id = ${anyOf(ids)}
  `.execute(database);
  return new Set(rows.map(({ id }) => id));
}

/** For bringing them back, with the number of the deletion. What was tied to something hidden is missing, and what would stay empty. */
export async function deletedObjects(
  database: Database,
  board: Id,
  ids: readonly Id[],
): Promise<Map<Id, { object: BoardObject; seq: Seq }>> {
  if (ids.length === 0) return new Map();
  const rows = await database
    .selectFrom('deleted_object')
    .select(['object_id', 'object', 'seq'])
    .where('board_id', '=', board)
    .where('object_id', '=', anyOf(ids))
    .where((builder) => builder.not(isBeingErased(builder)))
    .execute();
  const hidden = new Set([
    ...(await deletedAmongHidden(database, board, ids)),
    ...(await emptyAmong(
      database,
      board,
      rows.map(({ object }) => object),
    )),
  ]);
  return new Map(
    rows.flatMap(({ object_id: id, object, seq }) =>
      hidden.has(id) ? [] : [[id, { object: completeObject(object), seq }] as const],
    ),
  );
}

/** Texts that left the objects together with an entry, by object and field. */
export async function removedTextsOf(
  database: Database,
  board: Id,
  objects: readonly Id[],
): Promise<Map<string, TextField>> {
  if (objects.length === 0) return new Map();
  const rows = await database
    .selectFrom('removed_text')
    .select(['object_id', 'field', 'text'])
    .where('board_id', '=', board)
    .where('object_id', '=', anyOf(objects))
    .execute();
  return new Map(rows.map(({ object_id, field, text }) => [`${object_id}/${field}`, text]));
}

/** Those of the pictures that belong to the board. Whoever knows the id of a hidden one gets nothing. */
export async function picturesOf(
  database: Database,
  board: Id,
  ids: readonly Id[],
): Promise<Set<Id>> {
  if (ids.length === 0) return new Set();
  const rows = await database
    .selectFrom('media')
    .select('id')
    .where('board_id', '=', board)
    .where('id', '=', anyOf(ids))
    .execute();
  const secret = await secretPictures(database, board);
  return new Set(rows.map(({ id }) => id).filter((id) => !secret.has(id)));
}

/** What the administration allows for each board. */
export async function objectLimitOf(database: Database, board: Id): Promise<number> {
  const { limit } = await database
    .selectFrom('board')
    .innerJoin('organization', 'organization.id', 'board.organization_id')
    .select('organization.board_objects as limit')
    .where('board.id', '=', board)
    .executeTakeFirstOrThrow();
  return limit;
}

export interface BoardChanges {
  readonly seq: Seq;
  readonly saved: readonly SavedTransaction[];
  /** Objects that came back and are no longer deleted. */
  readonly restored: readonly Id[];
  readonly deleted: readonly { readonly object: BoardObject; readonly seq: Seq }[];
  /** By object and field, joined with a slash. */
  readonly removedTexts: ReadonlyMap<string, TextField>;
}

/** Needs the lock of the board. */
export async function saveChanges(
  transaction: Database,
  board: Id,
  { seq, saved, restored, deleted, removedTexts }: BoardChanges,
  now: Date,
): Promise<void> {
  await insertEntries(transaction, { board, seq, saved, now });
  if (restored.length > 0) {
    await transaction
      .deleteFrom('deleted_object')
      .where('board_id', '=', board)
      .where('object_id', '=', anyOf(restored))
      .execute();
  }
  if (deleted.length > 0) await insertDeleted(transaction, board, deleted, now);
  if (removedTexts.size > 0) await keepRemovedTexts(transaction, board, removedTexts, now);
  // Not all that leave the document count as deleted, for example those that are hidden.
  const gone = saved.flatMap(({ entry }) =>
    entry.operations.flatMap((each) => (each.op === 'delete' ? [each.object] : [])),
  );
  const shortened = [...removedTexts.keys()].map((place) => place.slice(0, place.indexOf('/')));
  await hideOutdated(transaction, board, [...gone, ...shortened, ...restored], seq);
}

/**
 * Also counts the board up, to save a round trip while others wait for the lock. One parameter for all
 * rows, because their number is not limited.
 */
async function insertEntries(
  transaction: Database,
  {
    board,
    seq,
    saved,
    now,
  }: {
    readonly board: Id;
    readonly seq: Seq;
    readonly saved: readonly SavedTransaction[];
    readonly now: Date;
  },
): Promise<void> {
  const rows = saved.map(({ entry, result }) => ({ ...entry, overruled: result.overruled }));
  await sql`
    with counted as (update board set seq = ${seq} where id = ${board}::uuid)
    insert into board_entry
      (board_id, seq, transaction_id, operations, overruled, shown_at, created_at)
    select ${board}::uuid, seq, transaction, operations, overruled, "shownAt", ${now}::timestamptz
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as entry
      (seq bigint, transaction uuid, operations jsonb, overruled jsonb, "shownAt" timestamptz)
  `.execute(transaction);
}

async function insertDeleted(
  transaction: Database,
  board: Id,
  deleted: BoardChanges['deleted'],
  now: Date,
): Promise<void> {
  await sql`
    insert into deleted_object (board_id, object_id, seq, object, deleted_at)
    select ${board}::uuid, (object ->> 'id')::uuid, seq, object, ${now}::timestamptz
    from jsonb_to_recordset(${JSON.stringify(deleted)}::jsonb) as gone (object jsonb, seq bigint)
  `.execute(transaction);
}

async function keepRemovedTexts(
  transaction: Database,
  board: Id,
  removedTexts: BoardChanges['removedTexts'],
  now: Date,
): Promise<void> {
  const rows = [...removedTexts].map(([place, text]) => {
    const end = place.indexOf('/');
    return { object: place.slice(0, end), field: place.slice(end + 1), text };
  });
  await sql`
    insert into removed_text (board_id, object_id, field, text, removed_at)
    select ${board}::uuid, object, field, text, ${now}::timestamptz
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as removed
      (object uuid, field text, text jsonb)
    on conflict (board_id, object_id, field)
      do update set text = excluded.text, removed_at = excluded.removed_at
  `.execute(transaction);
}

/** For objects that are as they once were. What an entry had lost in the meantime no longer belongs to it. */
export async function forgetRemovedTexts(
  transaction: Database,
  board: Id,
  objects: readonly Id[],
): Promise<void> {
  if (objects.length === 0) return;
  await transaction
    .deleteFrom('removed_text')
    .where('board_id', '=', board)
    .where('object_id', '=', anyOf(objects))
    .execute();
}

/** Never replaces a newer snapshot of another instance. The search finds what is in it. */
export async function saveSnapshot(
  database: Database,
  board: Id,
  state: BoardState,
  now: Date,
): Promise<void> {
  if (!database.isTransaction) {
    await database
      .transaction()
      .execute((transaction) => saveSnapshot(transaction, board, state, now));
    return;
  }
  const { seq, objects } = state;
  const snapshot = { seq, objects: JSON.stringify([...objects.values()]), created_at: now };
  await database
    .insertInto('board_snapshot')
    .values({ board_id: board, ...snapshot })
    .onConflict((conflict) =>
      conflict.column('board_id').doUpdateSet(snapshot).where('board_snapshot.seq', '<', seq),
    )
    .execute();
  await indexObjects(database, board, state);
}

/** One parameter for all ids, because a statement takes only a limited number of parameters. */
function anyOf(ids: readonly Id[]): RawBuilder<Id> {
  return sql<Id>`any(${ids}::uuid[])`;
}
