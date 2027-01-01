import { randomUUID } from 'node:crypto';
import type { BoardObject, Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { loadBoard } from '../src/document/document-store.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
import { eraseOldObjects } from '../src/keeper/old-objects.ts';
import { runRetentionIfDue } from '../src/keeper/retention-run.ts';
import {
  addNote,
  asKeeper,
  countRows,
  createFiles,
  deleteNote,
  demoBoard,
  tablesWith,
  takeSnapshot,
} from './support/keeper.ts';
import { accountOf, createDemoDatabase } from './support/server.ts';

const secret = 'Quittengelee im Keller';
let owner: Database;
let keeper: Database;

beforeEach(async () => {
  const databaseUrl = await createDemoDatabase();
  owner = connect(databaseUrl);
  keeper = connect(asKeeper(databaseUrl));
});

afterEach(async () => {
  await Promise.all([owner.destroy(), keeper.destroy()]);
});

/** A note that is gone since that many days, and the board as it is without it. */
async function deletedNote(board: Id, text: string, days: number): Promise<BoardObject> {
  const note = await addNote(owner, board, text);
  await deleteNote(owner, board, note);
  await takeSnapshot(owner, board);
  await sql`
    update deleted_object set deleted_at = now() - make_interval(secs => ${days * 86_400})
    where object_id = ${note.id}::uuid
  `.execute(owner);
  return note;
}

async function addVersion(note: BoardObject, kind: 'automatic' | 'named'): Promise<void> {
  await owner
    .insertInto('board_version')
    .values({
      id: randomUUID(),
      board_id: demoBoard,
      seq: 1,
      kind,
      name: kind === 'named' ? 'Milestone' : null,
      created_at: new Date(),
      created_by: null,
      objects: JSON.stringify([note]),
    })
    .execute();
}

async function orderErasing(object: Id): Promise<void> {
  await owner
    .insertInto('deletion_order')
    .values({
      id: randomUUID(),
      kind: 'objects',
      target: demoBoard,
      board_id: demoBoard,
      objects: [object],
      ordered_by: accountOf('mira'),
      ordered_at: new Date(),
    })
    .execute();
}

it.each([
  [30, 30.01, false],
  [30, 29.99, true],
  [7, 7.01, false],
  [7, 6.99, true],
])(
  'VWC-05 AK2: with a period of %d days and an object deleted %d days ago should decide by it',
  async (period, days, isKept) => {
    await sql`update organization set deleted_object_days = ${period}`.execute(owner);
    await deletedNote(demoBoard, secret, days);

    const result = await runRetentionIfDue(keeper, new Date());

    expect(result?.failures).toEqual([]);
    expect(result?.counts['objects']).toBe(isKept ? 0 : 1);
    expect((await tablesWith(owner, secret)).includes('deleted_object')).toBe(isKept);
  },
);

it('SVE-04 AK4: with an old object erased should leave nothing of it and the board as it was', async () => {
  await deletedNote(demoBoard, secret, 31);
  await deletedNote(demoBoard, 'Deleted yesterday', 1);
  const before = await loadBoard(owner, demoBoard);

  await runRetentionIfDue(keeper, new Date());

  expect(await tablesWith(owner, secret)).toEqual([]);
  expect(await tablesWith(owner, 'Deleted yesterday')).toContain('deleted_object');
  expect((await loadBoard(owner, demoBoard))?.state).toEqual(before?.state);
});

it('VWC-05 AK1: with a board that is not ready should name the failure and still do the others', async () => {
  const { rows } = await sql<{ id: Id }>`
    select id from board where id <> ${demoBoard}::uuid limit 1
  `.execute(owner);
  const other = rows[0]?.id ?? '';
  await deletedNote(other, secret, 31);
  await deletedNote(demoBoard, 'Waits', 31);
  // As if the snapshot had never been written.
  await sql`delete from board_snapshot where board_id = ${demoBoard}::uuid`.execute(owner);

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.failures).toMatchObject([
    { rule: 'objects', error: { code: 'snapshot_too_old' } },
  ]);
  expect(await tablesWith(owner, secret)).toEqual([]);
  expect(await tablesWith(owner, 'Waits')).toContain('deleted_object');
});

it('VWC-05 AK1: with a board that is not ready should still do all portions of the others', async () => {
  const { rows } = await sql<{ id: Id }>`
    select id from board where id <> ${demoBoard}::uuid limit 1
  `.execute(owner);
  const other = rows[0]?.id ?? '';
  await deletedNote(other, secret, 31);
  await deletedNote(other, secret, 32);
  await deletedNote(other, secret, 33);
  await deletedNote(demoBoard, 'Waits', 31);
  await sql`delete from board_snapshot where board_id = ${demoBoard}::uuid`.execute(owner);

  const attempt = eraseOldObjects(keeper, new Date(), 1);

  await expect(attempt).rejects.toMatchObject({ code: 'snapshot_too_old' });
  expect(await tablesWith(owner, secret)).toEqual([]);
  expect(await tablesWith(owner, 'Waits')).toContain('deleted_object');
});

it('SVE-04 AK4: with an order still open when the period ends should leave the object to the order', async () => {
  const note = await deletedNote(demoBoard, secret, 31);
  await addVersion(note, 'automatic');
  await orderErasing(note.id);
  const { files, remove } = await createFiles();

  const result = await runRetentionIfDue(keeper, new Date());
  const executed = await executeNextOrder(keeper, files, new Date());

  await remove();
  expect(result?.counts['objects']).toBe(0);
  expect(executed?.failure).toBeNull();
  expect(await tablesWith(owner, secret)).toEqual([]);
});

it('OBJ-15 AK5: with an old object erased should erase who has created and changed it', async () => {
  const note = await deletedNote(demoBoard, secret, 31);
  const at = new Date();
  await owner
    .insertInto('object_info')
    .values({
      ...{ board_id: demoBoard, object_id: note.id, is_sealed: false },
      ...{ created_at: at, created_by: accountOf('mira') },
      ...{ changed_at: at, changed_by: accountOf('aylin') },
    })
    .execute();

  await runRetentionIfDue(keeper, new Date());

  expect(await countRows(owner, 'object_info')).toBe(0);
});

/** A reaction to the object and a note for presenting it. */
async function addTraces(object: Id): Promise<void> {
  await sql`
    insert into note_reaction (board_id, object_id, person_id, emoji)
    values (${demoBoard}, ${object}, ${accountOf('mira')}, 'heart')
  `.execute(owner);
  await sql`
    insert into presenter_note (board_id, frame_id, person_id, text)
    values (${demoBoard}, ${object}, ${accountOf('mira')}, 'Only for me')
  `.execute(owner);
}

async function tracesOf(object: Id): Promise<number[]> {
  const { rows } = await sql<{ reactions: number; notes: number }>`
    select
      (select count(*) from note_reaction where object_id = ${object}::uuid) as reactions,
      (select count(*) from presenter_note where frame_id = ${object}::uuid) as notes
  `.execute(owner);
  return rows.flatMap(({ reactions, notes }) => [reactions, notes]);
}

it('SVE-04 AK4: with an old object erased should erase the reactions to it and the notes for presenting it', async () => {
  const [old, recent] = [
    await deletedNote(demoBoard, secret, 31),
    await deletedNote(demoBoard, 'Deleted yesterday', 1),
  ];
  await addTraces(old.id);
  await addTraces(recent.id);

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.failures).toEqual([]);
  expect([await tracesOf(old.id), await tracesOf(recent.id)]).toEqual([
    [0, 0],
    [1, 1],
  ]);
});

it('SVE-04 AK4: with traces of an object erased long ago should erase them and keep all others', async () => {
  const kept = await addNote(owner, demoBoard, 'Still here');
  const lost = randomUUID();
  await deletedNote(demoBoard, secret, 1);
  await sql`update board set forgotten_seq = 1 where id = ${demoBoard}::uuid`.execute(owner);
  await addTraces(kept.id);
  await addTraces(lost);

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.failures).toEqual([]);
  expect(result?.counts['left_traces']).toBe(1);
  expect([await tracesOf(lost), await tracesOf(kept.id)]).toEqual([
    [0, 0],
    [1, 1],
  ]);
});

it('SVE-04 AK4: with a board changed since its snapshot should leave the traces to the next run', async () => {
  const lost = randomUUID();
  await deletedNote(demoBoard, secret, 1);
  await sql`update board set forgotten_seq = 1 where id = ${demoBoard}::uuid`.execute(owner);
  await addTraces(lost);
  await addNote(owner, demoBoard, 'Newer than the snapshot');

  await runRetentionIfDue(keeper, new Date());

  expect(await tracesOf(lost)).toEqual([1, 1]);
});

it('SVE-03 AK1: with an old object in a named version should keep it there only', async () => {
  const note = await deletedNote(demoBoard, secret, 31);
  await addVersion(note, 'named');

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.counts['objects']).toBe(1);
  expect(await tablesWith(owner, secret)).toEqual(['board_version']);
});

it.each(['automatic', 'named'] as const)(
  'SVE-03 AK1: with an old object in a version made as %s should keep its traces as long as the version',
  async (kind) => {
    const note = await deletedNote(demoBoard, secret, 31);
    await addTraces(note.id);
    await addVersion(note, kind);

    const first = await runRetentionIfDue(keeper, new Date());
    const between = await tracesOf(note.id);
    await sql`delete from board_version`.execute(owner);
    const second = await runRetentionIfDue(keeper, new Date(Date.now() + 2 * 86_400_000));

    expect(first?.counts).toMatchObject({ objects: 1, left_traces: 0 });
    expect(between).toEqual([1, 1]);
    expect(second?.counts['left_traces']).toBe(1);
    expect(await tracesOf(note.id)).toEqual([0, 0]);
  },
);

it('SVE-03 AK1: with an object erased long ago but still in a version should keep only its traces', async () => {
  const note = await deletedNote(demoBoard, secret, 31);
  await runRetentionIfDue(keeper, new Date());
  const lost = randomUUID();
  await addVersion(note, 'named');
  await addTraces(note.id);
  await addTraces(lost);

  const result = await runRetentionIfDue(keeper, new Date(Date.now() + 2 * 86_400_000));

  expect(result?.failures).toEqual([]);
  expect([await tracesOf(note.id), await tracesOf(lost)]).toEqual([
    [1, 1],
    [0, 0],
  ]);
});

it('SVE-04 AK4: with an order for an object in a version should erase its traces at once', async () => {
  const note = await deletedNote(demoBoard, secret, 1);
  await addTraces(note.id);
  await addVersion(note, 'named');
  await orderErasing(note.id);
  const { files, remove } = await createFiles();

  const executed = await executeNextOrder(keeper, files, new Date());

  await remove();
  expect(executed?.failure).toBeNull();
  expect(await tracesOf(note.id)).toEqual([0, 0]);
  expect(await tablesWith(owner, secret)).toEqual([]);
});
