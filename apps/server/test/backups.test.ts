import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { backupSets } from '../src/backup/backup-set.ts';
import { requestFile, runBackups } from '../src/backup/run-backups.ts';
import { StatusFile } from '../src/backup/status.ts';
import { connect, type Database } from '../src/database/database.ts';
import { readRecords } from '../src/recovery/recovery-list.ts';
import { countRows, demoBoard } from './support/keeper.ts';
import { createDemoDatabase } from './support/server.ts';

const longestWait = { timeout: 10_000 };
const { publicKey } = generateKeyPairSync('x25519');
const logger = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
let root: string;
let owner: Database;
let database: Database;
let status: StatusFile;
let ending: AbortController;
let running: Promise<void>;

beforeEach(async () => {
  vi.resetAllMocks();
  root = await mkdtemp(join(tmpdir(), 'zukumi-backups-'));
  for (const name of ['backups', 'media', 'exchange', 'status']) await mkdir(join(root, name));
  await writeFile(join(root, 'settings-key'), 'key for settings');
  const url = new URL(await createDemoDatabase());
  owner = connect(url.href);
  // The demo content gives rights, and the tests begin with an empty list.
  await sql`delete from recovery_record`.execute(owner);
  url.username = 'zukumi_backup';
  database = connect(url.href);
  status = new StatusFile(join(root, 'status'));
  ending = new AbortController();
  running = Promise.resolve();
});

afterEach(async () => {
  ending.abort();
  await running;
  await Promise.all([owner.destroy(), database.destroy()]);
  await rm(root, { recursive: true });
});

async function dumpDatabase(): Promise<string> {
  await writeFile(join(root, 'dump'), 'all tables');
  return join(root, 'dump');
}

function start(dump: () => Promise<string> = dumpDatabase, now = () => new Date()): void {
  const configuration = {
    ...{ directory: join(root, 'backups'), mediaDirectory: join(root, 'media'), publicKey },
    ...{ exchangeDirectory: join(root, 'exchange'), statusDirectory: join(root, 'status') },
    settingsKeyPath: join(root, 'settings-key'),
  };
  const backing = { database, configuration, status, clock: { now }, logger, dumpDatabase: dump };
  running = runBackups(backing, ending.signal);
}

const sets = () => backupSets(join(root, 'backups'));

it('with no backup so far should make one at once and tell when', async () => {
  start();

  await vi.waitFor(async () => {
    expect((await status.read()).lastBackupAt).not.toBeNull();
  }, longestWait);
  expect(await sets()).toHaveLength(1);
  expect(await status.read()).toMatchObject({ failure: null, failedAt: null });
});

it('with somebody who asks should make another one', async () => {
  let time = Date.parse('2027-01-31T12:10:00Z');
  start(dumpDatabase, () => {
    time += 1000;
    return new Date(time);
  });
  await vi.waitFor(async () => {
    expect(await sets()).toHaveLength(1);
  }, longestWait);

  await writeFile(join(root, 'exchange', requestFile), '');

  await vi.waitFor(async () => {
    expect(await sets()).toHaveLength(2);
  }, longestWait);
  expect(await readdir(join(root, 'exchange'))).toEqual([]);
});

it('with the next hour begun should make the next backup, but not before', async () => {
  let time = Date.parse('2027-01-31T12:59:00Z');
  const dump = vi.fn(dumpDatabase);
  start(dump, () => new Date(time));
  await vi.waitFor(async () => {
    expect((await status.read()).lastBackupAt).toBe('2027-01-31T12:59:00.000Z');
  }, longestWait);

  // Two more looks at the same time show that nothing happens.
  time += 30_000;
  await vi.waitFor(async () => {
    expect((await status.read()).changesSavedAt).toBe('2027-01-31T12:59:30.000Z');
  }, longestWait);
  const before = dump.mock.calls.length;
  time += 30_000;

  await vi.waitFor(async () => {
    expect((await status.read()).lastBackupAt).toBe('2027-01-31T13:00:00.000Z');
  }, longestWait);
  expect(before).toBe(1);
});

it('with a database that cannot be read should say so and wait before the next attempt', async () => {
  const dump = vi.fn(() => Promise.reject(new Error('Words of somebody')));
  start(dump);

  await vi.waitFor(async () => {
    expect(await status.read()).toMatchObject({ failure: 'backup_failed', lastBackupAt: null });
  }, longestWait);

  await vi.waitFor(async () => {
    const { changesSavedAt, failedAt } = await status.read();
    expect(Date.parse(changesSavedAt ?? '')).toBeGreaterThan(Date.parse(failedAt ?? '') + 1500);
  }, longestWait);
  expect(dump).toHaveBeenCalledOnce();
  expect(JSON.stringify(logger.error.mock.calls)).not.toContain('Words of somebody');
});

it('with a list that cannot be read any more should keep the backup and name the problem', async () => {
  const old = join(root, 'backups', 'sets', '2026-12-01T02-00-00Z');
  await mkdir(old, { recursive: true });
  await writeFile(join(old, 'manifest.json'), '{');
  const now = new Date('2026-12-20T12:00:00Z');

  start(dumpDatabase, () => now);

  await vi.waitFor(async () => {
    expect(await status.read()).toMatchObject({
      ...{ failure: 'expiry_failed', lastBackupAt: now.toISOString() },
    });
  }, longestWait);
  expect(await sets()).toHaveLength(2);
});

it('with a deletion should have it outside of the database a moment later', async () => {
  start();

  await owner.deleteFrom('board').where('id', '=', demoBoard).execute();

  await vi.waitFor(async () => {
    const { records } = await readRecords(join(root, 'backups', 'changes'), new Date(0));
    expect(records).toMatchObject([{ source: 'board', key: { id: demoBoard }, change: null }]);
    // Goes only once the list is safely stored, so a reader may find it in both for a moment.
    expect(await countRows(owner, 'recovery_record')).toBe(0);
  }, longestWait);
});

it('with the signal to end should save what was deleted last', async () => {
  await sql`
    insert into recovery_record (happened_at, source, key)
    values (now(), 'team', ${JSON.stringify({ id: randomUUID() })}::jsonb)
  `.execute(owner);
  // Ends before the first look, so only the last one can find it.
  ending.abort();

  start();
  await running;

  const { records } = await readRecords(join(root, 'backups', 'changes'), new Date(0));
  expect(records).toHaveLength(1);
});

it('with a database out of reach should go on and not claim that deletions are saved', async () => {
  await sql`revoke delete on recovery_record from zukumi_backup`.execute(owner);

  start();

  await vi.waitFor(async () => {
    expect((await status.read()).lastBackupAt).not.toBeNull();
  }, longestWait);
  expect((await status.read()).changesSavedAt).toBeNull();
  expect(logger.error).toHaveBeenCalledWith(
    'deletions not saved',
    expect.objectContaining({ errorCode: '42501' }),
  );
});
