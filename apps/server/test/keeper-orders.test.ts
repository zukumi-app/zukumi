import { randomUUID } from 'node:crypto';
import type { BoardObject, Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { loadBoard } from '../src/document/document-store.ts';
import { eraseFromVersions } from '../src/keeper/erase-objects.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
import type { OrderKind } from '../src/keeper/tables.ts';
import { asApplication } from './database.ts';
import {
  addNote,
  asKeeper,
  countRows,
  createFiles,
  deleteNote,
  demoBoard,
  removeText,
  tablesWith,
  takeSnapshot,
} from './support/keeper.ts';
import { accountOf, createDemoDatabase } from './support/server.ts';

const secret = 'Quittengelee im Keller';
let owner: Database;
let application: Database;
let keeper: Database;
let place: Awaited<ReturnType<typeof createFiles>>;

beforeEach(async () => {
  place = await createFiles();
  const databaseUrl = await createDemoDatabase();
  owner = connect(databaseUrl);
  application = connect(asApplication(databaseUrl));
  keeper = connect(asKeeper(databaseUrl));
});

afterEach(async () => {
  await Promise.all([owner, application, keeper].map((database) => database.destroy()));
  await place.remove();
});

/** Gives an order as the server does. */
async function order(
  kind: OrderKind,
  target: Id,
  objects: Id[] | null = null,
  orderedAt = new Date(),
): Promise<Id> {
  const id = randomUUID();
  await application
    .insertInto('deletion_order')
    .values({
      id,
      kind,
      target,
      board_id: kind === 'objects' ? target : null,
      objects,
      ordered_by: accountOf('mira'),
      ordered_at: orderedAt,
    })
    .execute();
  return id;
}

async function addVersion(...objects: BoardObject[]): Promise<Id> {
  const id = randomUUID();
  await owner
    .insertInto('board_version')
    .values({
      id,
      board_id: demoBoard,
      seq: 1,
      kind: 'automatic',
      name: null,
      created_at: new Date(),
      created_by: null,
      objects: JSON.stringify(objects),
    })
    .execute();
  return id;
}

async function objectsInVersion(id: Id): Promise<Id[]> {
  const { objects } = await owner
    .selectFrom('board_version')
    .select('objects')
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  return objects.map((object) => object.id);
}

async function waitingForLock(): Promise<number> {
  const { rows } = await sql`
    select from pg_stat_activity
    where datname = current_database() and wait_event_type = 'Lock'
  `.execute(owner);
  return rows.length;
}

function orderRow(id: Id) {
  return owner
    .selectFrom('deletion_order')
    .select(['attempts', 'finished_at', 'next_attempt_at'])
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
}

it('SVE-04 AK4: with a deleted note should remove its content from every table', async () => {
  const note = await addNote(owner, demoBoard, secret);
  await deleteNote(owner, demoBoard, note);
  await takeSnapshot(owner, demoBoard);
  const id = await order('objects', demoBoard, [note.id]);
  const before = await tablesWith(owner, secret);

  const executed = await executeNextOrder(keeper, place.files, new Date());

  expect(before).toEqual(['board_entry', 'deleted_object']);
  expect(executed).toEqual({ id, kind: 'objects', failure: null, isWithdrawn: false });
  expect(await tablesWith(owner, secret)).toEqual([]);
});

it('SVE-04 AK4: with rows removed from an erased object should forget only their texts', async () => {
  const note = await addNote(owner, demoBoard, 'Note');
  await removeText(owner, { board: demoBoard, object: note.id, text: secret });
  await removeText(owner, { board: demoBoard, object: randomUUID(), text: 'Bleibt' });
  await deleteNote(owner, demoBoard, note);
  await takeSnapshot(owner, demoBoard);
  await order('objects', demoBoard, [note.id]);

  await executeNextOrder(keeper, place.files, new Date());

  expect(await tablesWith(owner, secret)).toEqual([]);
  expect(await tablesWith(owner, 'Bleibt')).toEqual(['removed_text']);
});

it('SVE-04 AK4: with a note in several versions should remove only this note from each', async () => {
  const note = await addNote(owner, demoBoard, secret);
  const other = await addNote(owner, demoBoard, 'Bleibt');
  await deleteNote(owner, demoBoard, note);
  await takeSnapshot(owner, demoBoard);
  const versions = [await addVersion(note, other), await addVersion(other, note)];
  await order('objects', demoBoard, [note.id]);

  const executed = await executeNextOrder(keeper, place.files, new Date());

  expect(executed?.failure).toBeNull();
  expect(await Promise.all(versions.map(objectsInVersion))).toEqual([[other.id], [other.id]]);
  expect(await tablesWith(owner, secret)).toEqual([]);
});

it('SVE-04 AK4: with an order that is refused should change no version', async () => {
  const note = await addNote(owner, demoBoard, secret);
  await takeSnapshot(owner, demoBoard);
  const version = await addVersion(note);
  await order('objects', demoBoard, [note.id]);

  const executed = await executeNextOrder(keeper, place.files, new Date());

  expect(executed?.failure).toMatchObject({ code: 'not_deleted' });
  expect(await objectsInVersion(version)).toEqual([note.id]);
});

it('SVE-04 AK4: with versions being cleaned should let people go on working on the board', async () => {
  const note = await addNote(owner, demoBoard, secret);
  await deleteNote(owner, demoBoard, note);
  await takeSnapshot(owner, demoBoard);
  const version = await addVersion(note);
  await order('objects', demoBoard, [note.id]);

  const { running } = await owner.transaction().execute(async (holding) => {
    await sql`select from board_version where id = ${version} for update`.execute(holding);
    const execution = executeNextOrder(keeper, place.files, new Date());
    await expect.poll(waitingForLock).toBe(1);
    await sql`select from board where id = ${demoBoard} for update nowait`.execute(application);
    // Wrapped, because the transaction would wait for the promise itself.
    return { running: execution };
  });

  expect((await running)?.failure).toBeNull();
  expect(await tablesWith(owner, secret)).toEqual([]);
});

it('SVE-04 AK4: with an attempt that was interrupted after the versions should finish the rest', async () => {
  const note = await addNote(owner, demoBoard, secret);
  await deleteNote(owner, demoBoard, note);
  await takeSnapshot(owner, demoBoard);
  await addVersion(note);
  const id = await order('objects', demoBoard, [note.id]);
  const interrupted = await owner
    .selectFrom('deletion_order')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  await eraseFromVersions(keeper, interrupted);
  const between = await tablesWith(owner, secret);

  const executed = await executeNextOrder(keeper, place.files, new Date());

  expect(between).toEqual(['board_entry', 'deleted_object']);
  expect(executed).toEqual({ id, kind: 'objects', failure: null, isWithdrawn: false });
  expect(await tablesWith(owner, secret)).toEqual([]);
});

it('SVE-04 AK4: with notes erased should remember the latest deletion that is forgotten', async () => {
  const first = await addNote(owner, demoBoard, secret);
  const second = await addNote(owner, demoBoard, secret);
  await deleteNote(owner, demoBoard, first);
  await deleteNote(owner, demoBoard, second);
  await takeSnapshot(owner, demoBoard);
  const { seq } = await owner
    .selectFrom('deleted_object')
    .select('seq')
    .where('object_id', '=', second.id)
    .executeTakeFirstOrThrow();
  await order('objects', demoBoard, [second.id], new Date(Date.now() - 1000));
  await order('objects', demoBoard, [first.id]);

  await executeNextOrder(keeper, place.files, new Date());
  await executeNextOrder(keeper, place.files, new Date());

  const board = await owner
    .selectFrom('board')
    .select('forgotten_seq')
    .where('id', '=', demoBoard)
    .executeTakeFirstOrThrow();
  expect(board.forgotten_seq).toBe(seq);
});

it('SVE-04 AK4: with a text the search still knows should erase it there as well', async () => {
  const note = await addNote(owner, demoBoard, secret);
  await deleteNote(owner, demoBoard, note);
  await takeSnapshot(owner, demoBoard);
  // As after a snapshot by a server that does not know the search.
  await owner
    .insertInto('board_text')
    .values({
      board_id: demoBoard,
      source: 'object',
      source_id: note.id,
      object_id: note.id,
      text: secret,
      folded: secret.toLowerCase(),
    })
    .execute();
  await order('objects', demoBoard, [note.id]);

  await executeNextOrder(keeper, place.files, new Date());

  expect(await tablesWith(owner, secret)).toEqual([]);
});

it('SVE-04 AK4: with a note erased should leave the rest of the board as it was', async () => {
  const note = await addNote(owner, demoBoard, secret);
  const other = await addNote(owner, demoBoard, 'Bleibt');
  await deleteNote(owner, demoBoard, note);
  await deleteNote(owner, demoBoard, other);
  await takeSnapshot(owner, demoBoard);
  const before = await loadBoard(owner, demoBoard);
  const entries = await countRows(owner, 'board_entry');
  await order('objects', demoBoard, [note.id]);

  await executeNextOrder(keeper, place.files, new Date());

  const after = await loadBoard(owner, demoBoard);
  expect(after?.state).toEqual(before?.state);
  expect([...(after?.deleted.keys() ?? [])]).toEqual([other.id]);
  expect(await countRows(owner, 'board_entry')).toBe(entries);
  expect(await tablesWith(owner, 'Bleibt')).toEqual(['board_entry', 'deleted_object']);
});

it('SVE-04 AK4: with an instance that is behind should still tell it about the deletion', async () => {
  const note = await addNote(owner, demoBoard, secret);
  await deleteNote(owner, demoBoard, note);
  await takeSnapshot(owner, demoBoard);
  await order('objects', demoBoard, [note.id]);

  await executeNextOrder(keeper, place.files, new Date());

  const [last] = await owner
    .selectFrom('board_entry')
    .select('operations')
    .where('board_id', '=', demoBoard)
    .orderBy('seq', 'desc')
    .limit(1)
    .execute();
  expect(last?.operations).toEqual([{ op: 'delete', object: note.id }]);
});

it('SVE-04 AK4: with a note that is on the board should refuse and delete nothing', async () => {
  const note = await addNote(owner, demoBoard, secret);
  await takeSnapshot(owner, demoBoard);
  const id = await order('objects', demoBoard, [note.id]);

  const executed = await executeNextOrder(keeper, place.files, new Date());

  expect(executed?.failure).toMatchObject({ code: 'not_deleted' });
  expect(await tablesWith(owner, secret)).toEqual(['board_entry', 'board_snapshot', 'board_text']);
  expect(await orderRow(id)).toMatchObject({ attempts: 1, finished_at: null });
});

it('SVE-04 AK4: with only some of the notes deleted should delete none of them', async () => {
  const deleted = await addNote(owner, demoBoard, secret);
  const present = await addNote(owner, demoBoard, 'Noch da');
  await deleteNote(owner, demoBoard, deleted);
  await takeSnapshot(owner, demoBoard);
  await order('objects', demoBoard, [deleted.id, present.id]);

  const executed = await executeNextOrder(keeper, place.files, new Date());

  expect(executed?.failure).toMatchObject({ code: 'not_deleted' });
  expect(await tablesWith(owner, secret)).toEqual(['board_entry', 'deleted_object']);
});

it('SVE-04 AK4: with a snapshot that still contains the note should refuse', async () => {
  const note = await addNote(owner, demoBoard, secret);
  await takeSnapshot(owner, demoBoard);
  await deleteNote(owner, demoBoard, note);
  await order('objects', demoBoard, [note.id]);

  const executed = await executeNextOrder(keeper, place.files, new Date());

  expect(executed?.failure).toMatchObject({ code: 'snapshot_too_old' });
  expect(await tablesWith(owner, secret)).toEqual([
    'board_entry',
    'board_snapshot',
    'board_text',
    'deleted_object',
  ]);
});

it('SVE-04 AK4: with a new snapshot after a refusal should succeed later', async () => {
  const note = await addNote(owner, demoBoard, secret);
  await deleteNote(owner, demoBoard, note);
  const id = await order('objects', demoBoard, [note.id]);
  const now = new Date();
  await executeNextOrder(keeper, place.files, now);
  await takeSnapshot(owner, demoBoard);
  const later = new Date(now.getTime() + 1000);

  const executed = await executeNextOrder(keeper, place.files, later);

  expect(executed?.failure).toBeNull();
  expect(await orderRow(id)).toMatchObject({ finished_at: later });
});

it('VWC-04 AK1: with an order for an account should refuse, because accounts need none', async () => {
  const id = await order('account', accountOf('jonas'));
  const tables = ['board', 'account', 'board_entry'];
  const before = await Promise.all(tables.map((table) => countRows(owner, table)));

  const executed = await executeNextOrder(keeper, place.files, new Date());

  expect(executed?.failure).toMatchObject({ code: 'unknown_kind' });
  expect(await Promise.all(tables.map((table) => countRows(owner, table)))).toEqual(before);
  expect(await orderRow(id)).toMatchObject({ finished_at: null });
});

it('SVE-04 AK4: with a refused order should go on with the next one', async () => {
  const note = await addNote(owner, demoBoard, secret);
  await deleteNote(owner, demoBoard, note);
  await takeSnapshot(owner, demoBoard);
  const now = new Date();
  const refused = await order('account', accountOf('jonas'), null, new Date(now.getTime() - 5000));
  const justified = await order('objects', demoBoard, [note.id]);

  const executed = [
    await executeNextOrder(keeper, place.files, now),
    await executeNextOrder(keeper, place.files, now),
  ];

  expect(executed.map((each) => each?.id)).toEqual([refused, justified]);
  expect(await executeNextOrder(keeper, place.files, now)).toBeNull();
});

it('SVE-04 AK4: with a board that is gone should count the order as done', async () => {
  const id = await order('objects', randomUUID(), [randomUUID()]);

  const executed = await executeNextOrder(keeper, place.files, new Date());

  expect(executed).toEqual({ id, kind: 'objects', failure: null, isWithdrawn: false });
});
