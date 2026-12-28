import { randomUUID } from 'node:crypto';
import type { BoardObject, Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { loadBoard } from '../src/document/document-store.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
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

it('SVE-04 AK4: with an order still open when the period ends should leave the object to the order', async () => {
  const note = await deletedNote(demoBoard, secret, 31);
  await addVersion(note, 'automatic');
  await owner
    .insertInto('deletion_order')
    .values({
      id: randomUUID(),
      kind: 'objects',
      target: demoBoard,
      board_id: demoBoard,
      objects: [note.id],
      ordered_by: accountOf('mira'),
      ordered_at: new Date(),
    })
    .execute();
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

it('SVE-03 AK1: with an old object in a named version should keep it there only', async () => {
  const note = await deletedNote(demoBoard, secret, 31);
  await addVersion(note, 'named');

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.counts['objects']).toBe(1);
  expect(await tablesWith(owner, secret)).toEqual(['board_version']);
});
