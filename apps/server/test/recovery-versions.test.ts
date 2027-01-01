import { randomUUID } from 'node:crypto';
import type { BoardObject, Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { loadBoard } from '../src/document/document-store.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
import { renewHistories, replayRecords, type Replayed } from '../src/recovery/replay.ts';
import {
  addNote,
  asKeeper,
  countRows,
  createFiles,
  demoBoard,
  tablesWith,
} from './support/keeper.ts';
import { createDemoDatabase } from './support/server.ts';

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

/** A note as a version has it, which is neither on the board nor among the deleted objects. */
async function formerNote(text: string): Promise<BoardObject> {
  const note = await addNote(owner, demoBoard, text);
  await sql`
    delete from board_entry where board_id = ${demoBoard} and operations::text like ${`%${note.id}%`}
  `.execute(owner);
  await sql`update board set seq = seq - 1 where id = ${demoBoard}`.execute(owner);
  return note;
}

async function addVersion(objects: readonly unknown[], daysAgo: number): Promise<void> {
  await sql`
    insert into board_version (id, board_id, seq, kind, name, created_at, objects)
    values (gen_random_uuid(), ${demoBoard}, 1, 'named', 'Milestone',
      now() - make_interval(days => ${daysAgo}), ${JSON.stringify(objects)}::jsonb)
  `.execute(owner);
}

async function addPicture(): Promise<Id> {
  const id = randomUUID();
  await sql`
    insert into media (id, board_id, type, width, height, bytes, sha256, created_at)
    values (${id}, ${demoBoard}, 'image/png', 1, 1, 7, sha256('picture'), now())
  `.execute(owner);
  return id;
}

const eraseAgain = (...objects: readonly Id[]): Promise<Replayed> =>
  replayRecords(owner, [
    {
      ...{ id: 1, at: new Date().toISOString(), source: 'deletion_order', change: null },
      key: { board_id: demoBoard, objects },
    },
  ]);

it('SVE-04 AK4: with an object erased after the backup that only versions still have should erase it there', async () => {
  const [note, kept] = [await formerNote(secret), await formerNote('Stays in the version')];
  const picture = await addPicture();
  await addVersion([note, kept], 40);
  await addVersion([{ ...note, props: { ...note.props, media: picture } }], 35);
  const before = await loadBoard(owner, demoBoard);
  const { files, remove } = await createFiles();

  const { failures } = await eraseAgain(note.id);
  await renewHistories(owner);
  const executed = await executeNextOrder(keeper, files, new Date());

  await remove();
  expect(failures).toEqual([]);
  expect(executed).toMatchObject({ kind: 'objects', failure: null });
  expect(await tablesWith(owner, secret)).toEqual([]);
  expect(await tablesWith(owner, 'Stays in the version')).toEqual(['board_version']);
  expect((await loadBoard(owner, demoBoard))?.state.objects).toEqual(before?.state.objects);
  const { unused_since: unusedSince } = await owner
    .selectFrom('media')
    .select('unused_since')
    .where('id', '=', picture)
    .executeTakeFirstOrThrow();
  expect(unusedSince).toEqual(new Date(0));
});

it('with an erased object the backup has never had should order nothing', async () => {
  await addVersion([await formerNote('Stays in the version')], 40);

  await eraseAgain(randomUUID());

  expect(await countRows(owner, 'deletion_order')).toBe(0);
  expect(await countRows(owner, 'deleted_object')).toBe(0);
});
