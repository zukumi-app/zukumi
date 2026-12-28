import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
import { retentionRules } from '../src/keeper/retention-rules.ts';
import { runRetentionIfDue } from '../src/keeper/retention-run.ts';
import { setComment } from '../src/search/board-texts.ts';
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
let place: Awaited<ReturnType<typeof createFiles>>;

beforeEach(async () => {
  place = await createFiles();
  const databaseUrl = await createDemoDatabase();
  owner = connect(databaseUrl);
  keeper = connect(asKeeper(databaseUrl));
});

afterEach(async () => {
  await Promise.all([owner.destroy(), keeper.destroy()]);
  await place.remove();
});

async function waitingForLock(): Promise<number> {
  const { rows } = await sql`
    select from pg_stat_activity
    where datname = current_database() and wait_event_type = 'Lock'
  `.execute(owner);
  return rows.length;
}

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60_000);
}

async function addThread(object: Id | null = null): Promise<Id> {
  const id = randomUUID();
  await owner
    .insertInto('comment_thread')
    .values({
      id,
      board_id: demoBoard,
      object_id: object,
      place: object === null ? JSON.stringify({ x: 0, y: 0 }) : null,
      created_at: daysAgo(100),
      version: 1,
    })
    .execute();
  return id;
}

/** With somebody who has read it and somebody who is notified. */
async function addComment(thread: Id, text: string, deletedAt: Date | null = null): Promise<void> {
  const comment = randomUUID();
  const body = [{ type: 'text' as const, text }];
  await owner
    .insertInto('comment')
    .values({
      id: comment,
      thread_id: thread,
      author_id: accountOf('mira'),
      body: JSON.stringify(body),
      created_at: daysAgo(100),
      deleted_at: deletedAt,
      deleted_by: deletedAt === null ? null : accountOf('mira'),
    })
    .execute();
  await setComment(owner, demoBoard, { id: comment, object: null, body });
  await sql`
    insert into comment_read (person_id, thread_id, read_until)
    values (${accountOf('jonas')}::uuid, ${thread}::uuid, now()) on conflict do nothing
  `.execute(owner);
  await sql`
    insert into notification (id, person_id, kind, board_id, thread_id, comment_id, created_at)
    values (
      gen_random_uuid(), ${accountOf('jonas')}::uuid, 'mention', ${demoBoard}::uuid,
      ${thread}::uuid, ${comment}::uuid, now()
    )
  `.execute(owner);
}

it('VWC-05 AK1: with a comment deleted 30 days ago should erase its text', async () => {
  const thread = await addThread();
  await addComment(thread, secret, daysAgo(30.01));
  await addComment(thread, 'Stays');

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.counts).toMatchObject({ comments: 1, comment_threads: 0 });
  expect(await tablesWith(owner, secret)).toEqual([]);
  expect(await tablesWith(owner, 'Stays')).toEqual(['board_text', 'comment']);
});

it('VWC-05 AK1: with a comment deleted just under 30 days ago should keep it', async () => {
  await addComment(await addThread(), secret, daysAgo(29.99));

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.counts).toMatchObject({ comments: 0, comment_threads: 0 });
  expect(await tablesWith(owner, secret)).toEqual(['board_text', 'comment']);
});

it.each([
  [7.01, 1],
  [6.99, 0],
])(
  'VWC-05 AK2: with a period of 7 days and a comment deleted %d days ago should erase %d',
  async (days, count) => {
    await sql`update organization set deleted_object_days = 7`.execute(owner);
    await addComment(await addThread(), secret, daysAgo(days));

    const result = await runRetentionIfDue(keeper, new Date());

    expect(result?.failures).toEqual([]);
    expect(result?.counts['comments']).toBe(count);
  },
);

it('ZUS-07 AK3: with a comment brought back during the run should keep it', async () => {
  await addComment(await addThread(), secret, daysAgo(31));

  const { running } = await owner.transaction().execute(async (restoring) => {
    await sql`update comment set deleted_at = null, deleted_by = null`.execute(restoring);
    const run = runRetentionIfDue(keeper, new Date());
    await expect.poll(waitingForLock).toBe(1);
    // Wrapped, because the transaction would wait for the promise itself.
    return { running: run };
  });

  expect((await running)?.counts).toMatchObject({ comments: 0, comment_threads: 0 });
  expect(await tablesWith(owner, secret)).toEqual(['board_text', 'comment']);
});

it('ZUS-07 AK3: with a comment erased first should bring nothing back afterwards', async () => {
  await addComment(await addThread(), secret, daysAgo(31));
  const rule = retentionRules.find(({ name }) => name === 'comments');

  const { restoring } = await keeper.transaction().execute(async (erasing) => {
    await rule?.deleteSome(erasing, new Date(), 10);
    const update = sql`update comment set deleted_at = null, deleted_by = null`.execute(owner);
    await expect.poll(waitingForLock).toBe(1);
    return { restoring: update };
  });

  expect((await restoring).numAffectedRows).toBe(0n);
  expect(await tablesWith(owner, secret)).toEqual([]);
});

it('VWC-05 AK1: with the last comment erased should leave nothing of the thread', async () => {
  await addComment(await addThread(), secret, daysAgo(31));

  await runRetentionIfDue(keeper, new Date());

  const tables = ['comment_thread', 'comment_read', 'notification'];
  expect(await Promise.all(tables.map((table) => countRows(owner, table)))).toEqual([0, 0, 0]);
});

it('VWC-05 AK1: with notifications older than 90 days should delete only those', async () => {
  await sql`
    insert into notification (id, person_id, kind, board_id, created_at)
    select gen_random_uuid(), ${accountOf('jonas')}::uuid, 'invited', ${demoBoard}::uuid, at
    from unnest(array[now() - interval '91 days', now() - interval '89 days']) as at
  `.execute(owner);

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.counts['notifications']).toBe(1);
  expect(await countRows(owner, 'notification')).toBe(1);
});

it('SVE-04 AK4: with an object erased should erase the comments on it and no others', async () => {
  const note = await addNote(owner, demoBoard, 'Note');
  await addComment(await addThread(note.id), secret);
  await addComment(await addThread(), 'Stays');
  await deleteNote(owner, demoBoard, note);
  await takeSnapshot(owner, demoBoard);
  await owner
    .insertInto('deletion_order')
    .values({
      id: randomUUID(),
      kind: 'objects',
      target: demoBoard,
      board_id: demoBoard,
      objects: [note.id],
      ordered_at: new Date(),
    })
    .execute();

  const executed = await executeNextOrder(keeper, place.files, new Date());

  expect(executed?.failure).toBeNull();
  expect(await tablesWith(owner, secret)).toEqual([]);
  expect(await countRows(owner, 'comment_thread')).toBe(1);
});

it('B20: with the role of the keeper should not read what somebody has written', async () => {
  const attempt = sql`select body from comment`.execute(keeper);

  await expect(attempt).rejects.toMatchObject({ code: '42501' });
});
