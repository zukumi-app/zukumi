import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { loadBoard } from '../src/document/document-store.ts';
import { BoardFiles } from '../src/keeper/board-files.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
import { runRetentionIfDue } from '../src/keeper/retention-run.ts';
import { asApplication } from './database.ts';
import {
  addNote,
  asKeeper,
  countRows,
  createFiles,
  demoBoard,
  tablesWith,
  takeSnapshot,
} from './support/keeper.ts';
import { accountOf, createDemoDatabase } from './support/server.ts';

const secret = 'Quittengelee im Keller';
const dayMs = 24 * 60 * 60 * 1000;
/** As long as it is without a shorter period. */
const trashMs = 30 * dayMs;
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

function setTrashed(board: Id, trashedAt: Date | null, database = application): Promise<unknown> {
  return database
    .updateTable('board')
    .set({ trashed_at: trashedAt })
    .where('id', '=', board)
    .execute();
}

async function order(target: Id): Promise<void> {
  await application
    .insertInto('deletion_order')
    .values({
      id: randomUUID(),
      kind: 'board',
      target,
      board_id: target,
      ordered_by: accountOf('mira'),
      ordered_at: new Date(),
    })
    .execute();
}

/** Brings the demo board back while the given action is waiting for it. */
async function whileBroughtBack<T>(act: () => Promise<T>): Promise<T> {
  const { running } = await application.transaction().execute(async (transaction) => {
    await setTrashed(demoBoard, null, transaction);
    const waiting = act();
    await expect
      .poll(async () => {
        const { rows } = await sql`
          select from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'
        `.execute(owner);
        return rows.length;
      })
      .toBe(1);
    // Wrapped, because the transaction would wait for the promise itself.
    return { running: waiting };
  });
  return running;
}

async function addPicture(board: Id): Promise<string> {
  const path = join(place.directory, board, 'ab12');
  await mkdir(join(place.directory, board));
  await writeFile(path, 'picture');
  return path;
}

async function boards(): Promise<Id[]> {
  const rows = await owner.selectFrom('board').select('id').execute();
  return rows.map(({ id }) => id);
}

it('BRD-05 AK3: with a board in the trash ordered to go should leave nothing of it', async () => {
  await addNote(owner, demoBoard, secret);
  await takeSnapshot(owner, demoBoard);
  const picture = await addPicture(demoBoard);
  const others = (await boards()).filter((id) => id !== demoBoard);
  await setTrashed(demoBoard, new Date());
  await order(demoBoard);

  const executed = await executeNextOrder(keeper, place.files, new Date());

  expect(executed?.failure).toBeNull();
  expect(await boards()).toEqual(others);
  expect(await tablesWith(owner, secret)).toEqual([]);
  // The order is the proof that it was carried out. The other table has no contents, only what a
  // recovery from an older backup needs to delete the board again.
  expect(await tablesWith(owner, demoBoard)).toEqual(['deletion_order', 'recovery_record']);
  expect(existsSync(picture)).toBe(false);
});

it('BRD-05 AK2: with the period over should delete the board with all versions and what is hidden on it', async () => {
  const now = new Date();
  const picture = await addPicture(demoBoard);
  const [other = ''] = (await boards()).filter((id) => id !== demoBoard);
  for (const [board, text] of [
    [demoBoard, secret],
    [other, 'Stays'],
  ] as const) {
    await sql`
      insert into board_version (id, board_id, seq, kind, name, created_at, objects)
      select gen_random_uuid(), ${board}::uuid, 1, kind, name, now(),
        jsonb_build_array(jsonb_build_object('text', ${text}::text))
      from (values ('named', 'Milestone'), ('automatic', null)) as version (kind, name)
    `.execute(owner);
  }
  const part = randomUUID();
  await sql`
    insert into withheld_part (board_id, id, type, hidden_by, seq, detached, secret_pictures)
    values (${demoBoard}, ${part}, 'object', ${accountOf('mira')}, 1, '[]', '{}')
  `.execute(owner);
  await sql`
    insert into withheld_object (board_id, object_id, part_id, object)
    values (${demoBoard}, gen_random_uuid(), ${part}, jsonb_build_object('text', ${secret}::text))
  `.execute(owner);
  await setTrashed(demoBoard, new Date(now.getTime() - 31 * dayMs));

  const result = await runRetentionIfDue(keeper, now);
  const executed = await executeNextOrder(keeper, place.files, now);

  expect(result?.failures).toEqual([]);
  expect(executed?.failure).toBeNull();
  expect(await boards()).toEqual([other]);
  expect(await tablesWith(owner, secret)).toEqual([]);
  expect(await countRows(owner, 'board_version')).toBe(2);
  expect(await tablesWith(owner, 'Stays')).toEqual(['board_version']);
  expect(existsSync(picture)).toBe(false);
});

it('BRD-05 AK3: with a board outside the trash should refuse a forged order', async () => {
  const picture = await addPicture(demoBoard);
  await order(demoBoard);

  const executed = await executeNextOrder(keeper, place.files, new Date());

  expect(executed?.failure).toMatchObject({ code: 'not_in_trash' });
  expect(await boards()).toContain(demoBoard);
  expect(existsSync(picture)).toBe(true);
});

it('BRD-05 AK3: with the pictures of another board should keep them', async () => {
  const [other = ''] = (await boards()).filter((id) => id !== demoBoard);
  const picture = await addPicture(other);
  await setTrashed(demoBoard, new Date());
  await order(demoBoard);

  await executeNextOrder(keeper, place.files, new Date());

  expect(existsSync(picture)).toBe(true);
});

it('BRD-05 AK1: with a board brought back while its deletion starts should keep all of it', async () => {
  const picture = await addPicture(demoBoard);
  await setTrashed(demoBoard, new Date());
  await order(demoBoard);

  const executed = await whileBroughtBack(() => executeNextOrder(keeper, place.files, new Date()));

  expect(executed?.failure).toMatchObject({ code: 'not_in_trash' });
  expect(await boards()).toContain(demoBoard);
  expect(existsSync(picture)).toBe(true);
});

it('BRD-05 AK1: with a board brought back while periods are checked should order nothing', async () => {
  const now = new Date();
  await setTrashed(demoBoard, new Date(now.getTime() - 2 * trashMs));

  const result = await whileBroughtBack(() => runRetentionIfDue(keeper, now));

  expect(result?.failures).toEqual([]);
  expect(result?.counts['boards']).toBe(0);
  expect(await countRows(owner, 'deletion_order')).toBe(0);
  expect(await boards()).toContain(demoBoard);
});

it('BRD-05 AK3: with the clock of the ordering instance behind should still delete the board', async () => {
  await order(demoBoard);
  await setTrashed(demoBoard, new Date(Date.now() + 60_000));

  const executed = await executeNextOrder(keeper, place.files, new Date());

  expect(executed?.failure).toBeNull();
  expect(await boards()).not.toContain(demoBoard);
});

it('BRD-05 AK2: with the clock of the keeper ahead should not delete a board too early', async () => {
  const now = new Date();
  const picture = await addPicture(demoBoard);
  await setTrashed(demoBoard, now);
  const later = new Date(now.getTime() + 2 * trashMs);
  await runRetentionIfDue(keeper, later);

  const executed = await executeNextOrder(keeper, place.files, later);
  const attempt = sql`delete from board where id = ${demoBoard}`.execute(keeper);

  expect(executed).toMatchObject({ failure: null, isWithdrawn: true });
  await expect(attempt).rejects.toMatchObject({ code: '42501' });
  expect(await boards()).toContain(demoBoard);
  expect(existsSync(picture)).toBe(true);
});

it('BRD-05 AK2: with a longer period since the order should withdraw it until the time is over', async () => {
  const now = new Date();
  const picture = await addPicture(demoBoard);
  await sql`update organization set trash_days = 1`.execute(owner);
  await setTrashed(demoBoard, new Date(now.getTime() - 2 * dayMs));
  await runRetentionIfDue(keeper, now);
  await sql`update organization set trash_days = 30`.execute(owner);

  const executed = await executeNextOrder(keeper, place.files, now);
  const ordersLeft = await countRows(owner, 'deletion_order');
  await setTrashed(demoBoard, new Date(now.getTime() - 31 * dayMs));
  await sql`delete from retention_run`.execute(owner);
  const result = await runRetentionIfDue(keeper, now);

  expect(executed).toMatchObject({ kind: 'board', failure: null, isWithdrawn: true });
  expect(ordersLeft).toBe(0);
  expect(await boards()).toContain(demoBoard);
  expect(existsSync(picture)).toBe(true);
  expect(result?.counts['boards']).toBe(1);
});

it('BRD-05 AK3: with a longer period should still carry out what a person has ordered', async () => {
  await setTrashed(demoBoard, new Date());
  await order(demoBoard);

  const executed = await executeNextOrder(keeper, place.files, new Date());

  expect(executed).toMatchObject({ failure: null, isWithdrawn: false });
  expect(await boards()).not.toContain(demoBoard);
});

it('BRD-05 AK3: with the database failing halfway should keep the board and its pictures', async () => {
  const picture = await addPicture(demoBoard);
  const before = await loadBoard(owner, demoBoard);
  await setTrashed(demoBoard, new Date());
  await order(demoBoard);
  // Fails after everything that belongs to the board has been deleted.
  await sql`
    create function fail() returns trigger language plpgsql as $$
    begin raise exception 'interrupted'; end $$
  `.execute(owner);
  await sql`
    create constraint trigger fail after delete on board
    initially deferred for each row execute function fail()
  `.execute(owner);

  const executed = await executeNextOrder(keeper, place.files, new Date());

  expect(executed?.failure).toMatchObject({ message: 'interrupted' });
  expect(await loadBoard(owner, demoBoard)).toEqual(before);
  expect(existsSync(picture)).toBe(true);
});

it('BRD-05 AK3: with an interruption before the pictures should delete them the next time', async () => {
  const picture = await addPicture(demoBoard);
  await setTrashed(demoBoard, new Date());
  await order(demoBoard);
  const broken = new BoardFiles(place.directory);
  vi.spyOn(broken, 'erase').mockRejectedValue(new Error('busy'));
  const interrupted = await executeNextOrder(keeper, broken, new Date());
  const isLeft = existsSync(picture);

  const repeated = await executeNextOrder(keeper, place.files, new Date(Date.now() + 60_000));

  expect(interrupted?.failure).toMatchObject({ message: 'busy' });
  expect(isLeft).toBe(true);
  expect(repeated?.failure).toBeNull();
  expect(await boards()).not.toContain(demoBoard);
  expect(existsSync(picture)).toBe(false);
});

it.each([
  ['a board that exists', 61, true],
  ['nothing', 61, false],
  ['nothing', 59, true],
])(
  'BRD-04 AK1: with an order for the files of %s, due in an hour, should after %d minutes keep them: %s',
  async (whose, minutes, isKept) => {
    const now = new Date();
    const target = whose === 'nothing' ? randomUUID() : demoBoard;
    const picture = await addPicture(target);
    await application
      .insertInto('deletion_order')
      .values({
        id: randomUUID(),
        kind: 'files',
        target,
        ordered_at: now,
        next_attempt_at: new Date(now.getTime() + 60 * 60_000),
      })
      .execute();
    const later = new Date(now.getTime() + minutes * 60_000);

    const executed = await executeNextOrder(keeper, place.files, later);
    const next = await executeNextOrder(keeper, place.files, later);

    expect(executed?.kind ?? null).toBe(minutes > 60 ? 'files' : null);
    expect(executed?.failure ?? null).toBeNull();
    expect(next).toBeNull();
    expect(existsSync(picture)).toBe(isKept);
    expect(await boards()).toContain(demoBoard);
  },
);

it('BRD-05 AK3: with the board already gone should still delete its pictures', async () => {
  const board = randomUUID();
  const picture = await addPicture(board);
  await order(board);

  const executed = await executeNextOrder(keeper, place.files, new Date());

  expect(executed?.failure).toBeNull();
  expect(existsSync(picture)).toBe(false);
});

it.each([
  [30, 30.01, 1],
  [30, 29.99, 0],
  [7, 7.01, 1],
  [7, 6.99, 0],
])(
  'BRD-05 AK2: with a period of %d days and a board in the trash for %d days should decide by it',
  async (period, days, count) => {
    const now = new Date();
    await sql`update organization set trash_days = ${period}`.execute(owner);
    const picture = await addPicture(demoBoard);
    await setTrashed(demoBoard, new Date(now.getTime() - days * dayMs));

    const result = await runRetentionIfDue(keeper, now);
    await executeNextOrder(keeper, place.files, now);

    expect(result?.failures).toEqual([]);
    expect(result?.counts['boards']).toBe(count);
    expect((await boards()).includes(demoBoard)).toBe(count === 0);
    expect(existsSync(picture)).toBe(count === 0);
  },
);

it('BRD-05 AK2: with a deletion already ordered should not order it again', async () => {
  const now = new Date();
  await setTrashed(demoBoard, new Date(now.getTime() - 2 * trashMs));
  await order(demoBoard);

  const result = await runRetentionIfDue(keeper, now);

  expect(result?.counts['boards']).toBe(0);
  expect(await countRows(owner, 'deletion_order')).toBe(1);
});

it('BRD-05 AK2: with one board that cannot be deleted should delete the others', async () => {
  const now = new Date();
  const long = new Date(now.getTime() - 2 * trashMs);
  const all = await boards();
  await Promise.all(all.map((id) => setTrashed(id, long)));
  const erase = place.files.erase.bind(place.files);
  vi.spyOn(place.files, 'erase').mockImplementation((board) =>
    board === demoBoard ? Promise.reject(new Error('busy')) : erase(board),
  );
  await runRetentionIfDue(keeper, now);

  const first = await executeNextOrder(keeper, place.files, now);
  const second = await executeNextOrder(keeper, place.files, now);

  expect(all).toHaveLength(2);
  expect([first, second].filter((each) => each?.failure === null)).toHaveLength(1);
  expect(await boards()).toEqual([]);
});

it('BRD-05 AK2, VWC-01 AK3: with a board deleted should keep the entries about it in the audit log', async () => {
  await sql`
    insert into audit_event (id, happened_at, action, target_type, target_id)
    values (gen_random_uuid(), now(), 'board.erased', 'board', ${demoBoard}::uuid)
  `.execute(owner);
  await setTrashed(demoBoard, new Date());
  await order(demoBoard);

  await executeNextOrder(keeper, place.files, new Date());

  expect(await countRows(owner, 'audit_event')).toBe(1);
});

it.each(['../outside', '', 'demo'])(
  'with "%s" instead of an id should delete no files',
  async (id) => {
    await expect(place.files.erase(id)).rejects.toThrow();
  },
);
