import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BoardObject, Id } from '@zukumi/model';
import { boardPageSchema, createdLinkSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeBackup } from '../src/backup/make-backup.ts';
import { connect, type Database } from '../src/database/database.ts';
import { loadBoard } from '../src/document/document-store.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
import { recover, type RecoveryReport } from '../src/recovery/recover.ts';
import { moveRecords, readRecords } from '../src/recovery/recovery-list.ts';
import { renewHistories, replayRecords } from '../src/recovery/replay.ts';
import { createDatabase } from './database.ts';
import type { Client } from './support/client.ts';
import { dump, load } from './support/dumps.ts';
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
import { accountOf, startServer, type TestServer } from './support/server.ts';
import { trashedAtOf } from './support/trash.ts';

const secret = 'Quittengelee im Keller';
const { publicKey } = generateKeyPairSync('x25519');
let root: string;
let before: TestServer;
let after: TestServer;
let recovered: Database;
let aylin: Client;
let shared: Id;
let trashed: Id;
let erased: Id;
let late: Id;
let link: Id;
let boardsBefore: BoardNumbers[];
let report: RecoveryReport;

/** Which history a board has and how far it has come. */
interface BoardNumbers {
  readonly id: Id;
  readonly epoch: Id;
  readonly seq: number;
}

const numbersOfBoards = (database: Database): Promise<BoardNumbers[]> =>
  database.selectFrom('board').select(['id', 'epoch', 'seq']).orderBy('id').execute();

const boardRow = (database: Database, id: Id) =>
  database.selectFrom('board').selectAll().where('id', '=', id).executeTakeFirst();

/** Deletes, locks and withdraws what the backup still has. */
async function changeAfterBackup(note: BoardObject): Promise<void> {
  await aylin.request('DELETE', `/api/boards/${shared}/access/${accountOf('jonas')}`);
  await aylin.share(shared, accountOf('lotte'), 'view');
  await aylin.request('DELETE', `/api/boards/${shared}/links/${link}`);
  await aylin.request('POST', `/api/boards/${trashed}/trash`);
  await aylin.request('POST', `/api/boards/${erased}/trash`);
  await aylin.request('POST', `/api/boards/${erased}/erase`, {
    body: { name: 'Wrong plans', trashedAt: await trashedAtOf(before.database, erased) },
  });
  late = await aylin.createBoard('Late plans');
  await deleteNote(before.database, demoBoard, note);
  await takeSnapshot(before.database, demoBoard);
  await before.database
    .insertInto('deletion_order')
    .values({
      id: randomUUID(),
      kind: 'objects',
      target: demoBoard,
      board_id: demoBoard,
      objects: [note.id, randomUUID()],
      ordered_at: new Date(),
    })
    .execute();
  await sql`
    update account set blocked_at = now() where id = ${accountOf('emil')}::uuid
  `.execute(before.database);
  const files = await createFiles();
  const keeper = connect(asKeeper(before.databaseUrl));
  // The board goes first, because its order is the oldest.
  await executeNextOrder(keeper, files.files, new Date());
  await Promise.all([keeper.destroy(), files.remove()]);
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'zukumi-recovery-'));
  before = await startServer();
  aylin = await before.signIn('aylin');
  [shared, trashed, erased] = [
    await aylin.createBoard('Shared plans'),
    await aylin.createBoard('Old plans'),
    await aylin.createBoard('Wrong plans'),
  ];
  await aylin.share(shared, accountOf('jonas'), 'edit');
  await aylin.share(shared, accountOf('lotte'), 'edit');
  const { body } = await aylin.request('POST', `/api/boards/${shared}/links`, {
    body: { right: 'view', expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString() },
  });
  link = createdLinkSchema.parse(body).link.id;
  const note = await addNote(before.database, demoBoard, secret);
  await before.database.updateTable('account').set({ email_confirmed_at: new Date() }).execute();
  boardsBefore = await numbersOfBoards(before.database);

  const directory = join(root, 'backups');
  const dumped = dump(before.databaseUrl);
  const dumpDatabase = async () => {
    await writeFile(join(root, 'dump'), dumped);
    return join(root, 'dump');
  };
  const settingsKeyPath = join(root, 'settings-key');
  await writeFile(settingsKeyPath, 'key for settings');
  const set = await makeBackup(
    { dumpDatabase, mediaDirectory: before.mediaDirectory, settingsKeyPath },
    directory,
    publicKey,
    new Date(),
  );

  await changeAfterBackup(note);
  await moveRecords(before.database, join(directory, 'changes'), new Date());

  const databaseUrl = await createDatabase();
  load(databaseUrl, dumped);
  recovered = connect(databaseUrl);
  report = await recover(recovered, directory, set);
  after = await startServer({ databaseUrl });
}, 120_000);

afterAll(async () => {
  await Promise.all([before.close(), after.close(), recovered.destroy()]);
  await rm(root, { recursive: true });
});

it('with everything in the list applied should report no failure', () => {
  expect(report).toMatchObject({ failures: [], damagedRecords: 0, unreadableBoards: [] });
  expect(report.applied).toBeGreaterThan(5);
});

it('with rights withdrawn after the backup should not give them back', async () => {
  const jonas = await after.signIn('jonas');

  const { items } = await jonas.get('/api/boards', boardPageSchema);
  const rights = await recovered
    .selectFrom('board_access')
    .select(['account_id', 'access_right'])
    .where('board_id', '=', shared)
    .execute();

  expect(items.map(({ id }) => id)).not.toContain(shared);
  expect(rights).toEqual([{ account_id: accountOf('lotte'), access_right: 'view' }]);
});

it('with a link revoked after the backup should keep it closed', async () => {
  const row = await recovered
    .selectFrom('share_link')
    .select('revoked_at')
    .where('id', '=', link)
    .executeTakeFirst();

  expect(row?.revoked_at).toBeInstanceOf(Date);
});

it('with boards discarded and erased after the backup should bring neither back', async () => {
  expect((await boardRow(recovered, trashed))?.trashed_at).toBeInstanceOf(Date);
  expect(await boardRow(recovered, erased)).toBeUndefined();
  expect(await tablesWith(recovered, 'Wrong plans')).toEqual([]);
});

it('with an account locked after the backup should keep it locked', async () => {
  const row = await recovered
    .selectFrom('account')
    .select('blocked_at')
    .where('id', '=', accountOf('emil'))
    .executeTakeFirst();

  expect(row?.blocked_at).toBeInstanceOf(Date);
});

it('SVE-04 AK4: with an object erased after the backup should erase it again', async () => {
  const files = await createFiles();
  const keeper = connect(asKeeper(new URL(after.databaseUrl).href));

  let executed = await executeNextOrder(keeper, files.files, new Date());
  while (executed !== null) executed = await executeNextOrder(keeper, files.files, new Date());

  await Promise.all([keeper.destroy(), files.remove()]);
  expect(await tablesWith(recovered, secret)).toEqual([]);
});

it('ZUS-06 AK1: with every board should begin a new history far ahead of the old one', async () => {
  const kept = boardsBefore.filter(({ id }) => id !== erased);

  const boardsAfter = await numbersOfBoards(recovered);
  const loaded = await Promise.all(boardsAfter.map(({ id }) => loadBoard(recovered, id)));

  const renewed = new Map(boardsAfter.map((board) => [board.id, board]));
  const epochs = new Set(boardsBefore.map(({ epoch }) => epoch));
  const sizes = loaded.map((board) => board?.state.objects.size);
  expect([...renewed.keys()]).toEqual(kept.map(({ id }) => id));
  expect([...renewed.keys()]).toEqual(expect.arrayContaining([demoBoard, shared, trashed]));
  expect(boardsAfter.filter(({ epoch }) => epochs.has(epoch))).toEqual([]);
  expect(kept.filter(({ id, seq }) => (renewed.get(id)?.seq ?? 0) < seq + 1_000_000)).toEqual([]);
  expect(loaded.map((board) => [board?.state.epoch, board?.state.seq])).toEqual(
    boardsAfter.map(({ epoch, seq }) => [epoch, seq]),
  );
  // Both kinds have to be among them, because each could be treated in its own way.
  expect(sizes).toContain(0);
  expect(sizes.some((size) => size !== undefined && size > 0)).toBe(true);
});

it('with sessions from before should ask everybody to sign in again', async () => {
  const visitor = await after.signIn('mira');
  visitor.cookie = aylin.cookie;

  const { status } = await visitor.request('GET', '/api/me');

  expect(status).toBe(401);
  expect(report.endedSessions).toBeGreaterThan(0);
});

it('ZUG-05: with addresses confirmed before the backup should send no mail to them until the next sign-in', async () => {
  const kept = await recovered
    .selectFrom('account')
    .select('id')
    .where('email_confirmed_at', 'is not', null)
    .execute();

  expect(kept).toEqual([]);
});

it('with a board from after the backup should not have it', async () => {
  expect(await boardRow(recovered, late)).toBeUndefined();
});

it('with the replay itself should leave nothing waiting for the list', async () => {
  await sql`delete from recovery_record`.execute(recovered);
  const key = { board_id: shared, account_id: accountOf('lotte') };

  await replayRecords(recovered, [
    { id: 1, at: new Date().toISOString(), source: 'board_access', key, change: null },
  ]);

  expect(await countRows(recovered, 'recovery_record')).toBe(0);
});

it('with records that cannot be applied should name them and go on', async () => {
  const at = new Date().toISOString();

  const { applied, failures } = await replayRecords(recovered, [
    { id: 1, at, source: 'pg_authid', key: { id: randomUUID() }, change: null },
    { id: 2, at, source: 'board', key: { id: shared }, change: { team_id: randomUUID() } },
    { id: 3, at, source: 'board', key: { id: shared }, change: { trashed_at: at } },
  ]);

  expect(applied).toBe(1);
  expect(failures.map(({ source }) => source)).toEqual(['pg_authid', 'board']);
  expect((await boardRow(recovered, shared))?.trashed_at).toBeInstanceOf(Date);
});

it('with a vote and a round that ended after the backup should end them again', async () => {
  const [vote, round, started] = [randomUUID(), randomUUID(), new Date()];
  await sql`
    insert into vote (id, board_id, question, per_person, per_object, guests_may_vote, started_at)
    values (${vote}, ${trashed}, 'Which?', 3, 2, false, ${started})
  `.execute(recovered);
  await sql`
    insert into round (id, board_id, rect, names, others, starts_at, pointers_at)
    values (${round}, ${trashed}, '{}', 'shown', 'sheets', ${started}, '{"x":0,"y":0}')
  `.execute(recovered);
  const at = started.toISOString();

  await replayRecords(recovered, [
    { id: 1, at, source: 'vote', key: { id: vote }, change: { closed_at: at } },
    { id: 2, at, source: 'round', key: { id: round }, change: { shown_at: at } },
  ]);

  const { rows } = await sql<{ ends: Date | null }>`
    select ends_at as ends from vote where id = ${vote}
    union all select ends_at from round where id = ${round}
  `.execute(recovered);
  expect(rows.map(({ ends }) => ends instanceof Date)).toEqual([true, true]);
});

it('VWC-04 AK1: with an account deleted after the backup should lock it for the keeper', async () => {
  const at = new Date().toISOString();

  await replayRecords(recovered, [
    { id: 1, at, source: 'account', key: { id: accountOf('lotte') }, change: null },
  ]);

  const row = await recovered
    .selectFrom('account')
    .select(['blocked_at', 'deletion_at'])
    .where('id', '=', accountOf('lotte'))
    .executeTakeFirst();
  expect(row).toEqual({ blocked_at: new Date(at), deletion_at: new Date(at) });
});

it('with a board that cannot be read should name it and renew the others', async () => {
  const broken = await addBrokenBoard();

  const unreadable = await renewHistories(recovered);

  expect(unreadable).toEqual([broken]);
});

/** A gap in the entries, which no board survives. */
async function addBrokenBoard(): Promise<Id> {
  const person = await after.signIn('aylin');
  const board = await person.createBoard('Broken');
  await sql`
    insert into board_entry (board_id, seq, transaction_id, operations, overruled, created_at)
    values (${board}, 9, gen_random_uuid(), '[]', '[]', now())
  `.execute(recovered);
  return board;
}

it('with the list written twice and half a line should read each record and count the damage', async () => {
  const directory = join(root, 'list');
  await mkdir(directory);
  const record = { id: 4, at: '2027-01-31T10:00:00.000000Z', source: 'team', change: null };
  const line = JSON.stringify({ ...record, key: { id: randomUUID() } });
  await writeFile(join(directory, '2027-01-31.jsonl'), `\n${line}\n\n${line}\n{"id":5,"at`);
  await writeFile(join(directory, 'notes.txt'), 'x');

  const all = await readRecords(directory, new Date('2027-01-31T09:00:00Z'));
  const none = await readRecords(directory, new Date('2027-01-31T11:00:00Z'));

  expect([all.records.length, all.damaged, none.records.length]).toEqual([2, 1, 0]);
});

it('with the list out of reach should keep the records in the database', async () => {
  const [file, now] = [join(root, 'file'), new Date()];
  await writeFile(file, '');
  await before.database.deleteFrom('board').where('id', '=', late).execute();
  const waiting = await countRows(before.database, 'recovery_record');

  await expect(moveRecords(before.database, join(file, 'changes'), now)).rejects.toThrow();

  expect(waiting).toBe(1);
  expect(await countRows(before.database, 'recovery_record')).toBe(waiting);
  await moveRecords(before.database, join(root, 'other'), now);
  expect(await countRows(before.database, 'recovery_record')).toBe(0);
  const [name = ''] = await readdir(join(root, 'other'));
  expect(await readFile(join(root, 'other', name), 'utf8')).toContain(late);
});
