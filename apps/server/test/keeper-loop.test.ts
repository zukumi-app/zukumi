import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createClock } from '../src/clock.ts';
import { connect, type Database } from '../src/database/database.ts';
import { keep } from '../src/keeper/keep.ts';
import { asKeeper, countRows, createFiles, demoBoard } from './support/keeper.ts';
import { accountOf, createDemoDatabase } from './support/server.ts';

const longestWait = { timeout: 10_000 };
let owner: Database;
let keeper: Database;
let place: Awaited<ReturnType<typeof createFiles>>;
let ending: AbortController;
let running: Promise<void>;
const logger = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };

beforeEach(async () => {
  place = await createFiles();
  vi.resetAllMocks();
  const databaseUrl = await createDemoDatabase();
  owner = connect(databaseUrl);
  keeper = connect(asKeeper(databaseUrl));
  ending = new AbortController();
  running = Promise.resolve();
});

afterEach(async () => {
  ending.abort();
  await running;
  await Promise.all([owner.destroy(), keeper.destroy()]);
  await place.remove();
});

async function addBoards(count: number): Promise<Id[]> {
  const { rows } = await sql<{ id: Id }>`
    insert into board
      (id, organization_id, owner_id, created_by, creation_key, name, language, epoch)
    select gen_random_uuid(), organization_id, owner_id, created_by, gen_random_uuid(), 'Plans',
      'en', gen_random_uuid()
    from board cross join generate_series(1, ${count})
    where board.id = ${demoBoard}::uuid
    returning id
  `.execute(owner);
  return rows.map(({ id }) => id);
}

async function trash(boards: readonly Id[], since: string): Promise<void> {
  await sql`
    update board set trashed_at = now() - ${since}::interval where id = any(${boards}::uuid[])
  `.execute(owner);
}

function start(clock = createClock()): void {
  running = keep({ database: keeper, files: place.files, clock, logger }, ending.signal);
}

it('VWC-05 AK1: with ended sessions at the start should delete them and log numbers only', async () => {
  await sql`
    insert into session (token_hash, account_id, created_at, expires_at)
    values ('\\x01', ${accountOf('mira')}::uuid, now(), now())
  `.execute(owner);

  start();

  await vi.waitFor(() => {
    expect(logger.log).toHaveBeenCalledWith('retention completed', {
      boards: 0,
      unused_boards: 0,
      objects: 0,
      left_traces: 0,
      sessions: 1,
      share_links: 0,
      guest_sessions: 0,
      entries: 0,
      visits: 0,
      comments: 0,
      comment_threads: 0,
      notifications: 0,
      audit_events: 0,
      removed_texts: 0,
      withheld_texts: 0,
      versions: 0,
      access_requests: 0,
      invitation_counts: 0,
      admin_visits: 0,
      creation_keys: 0,
      recovery_records: 0,
      sent_mails: 0,
      sign_in_attempts: 0,
      unused_pictures: 0,
    });
  }, longestWait);
  expect(await countRows(owner, 'session')).toBe(0);
});

it('VWC-05 AK1: with its own clock far ahead should delete nothing too early', async () => {
  await sql`update board set trashed_at = now()`.execute(owner);
  await sql`
    insert into session (token_hash, account_id, created_at, expires_at)
    values ('\\x01', ${accountOf('mira')}::uuid, now(), now() + interval '1 hour')
  `.execute(owner);

  start(createClock(60 * 24 * 60 * 60_000));

  await vi.waitFor(() => {
    expect(logger.log).toHaveBeenCalledWith(
      'retention completed',
      expect.objectContaining({ boards: 0, sessions: 0 }),
    );
  }, longestWait);
  expect(await countRows(owner, 'deletion_order')).toBe(0);
  expect(await countRows(owner, 'board')).toBe(2);
});

it('BRD-05 AK2: with the first start among existing boards should delete only what is due', async () => {
  const [inUse, young, old, ordered] = [
    await addBoards(10),
    await addBoards(5),
    await addBoards(3),
    await addBoards(2),
  ];
  await trash(young, '29 days 23 hours');
  await trash(old, '30 days 1 minute');
  await trash(ordered, '1 minute');
  await sql`
    insert into deletion_order (id, kind, target, board_id, ordered_by, ordered_at)
    select gen_random_uuid(), 'board', id, id, ${accountOf('mira')}::uuid, now()
    from unnest(${ordered}::uuid[]) as id
  `.execute(owner);
  const all = [...inUse, ...young, ...old, ...ordered];
  await Promise.all(all.map((id) => mkdir(join(place.directory, id))));

  start();

  await vi.waitFor(async () => {
    const open = await owner
      .selectFrom('deletion_order')
      .select('id')
      .where('finished_at', 'is', null)
      .execute();
    expect(logger.log).toHaveBeenCalledWith('retention completed', expect.anything());
    expect(open).toEqual([]);
  }, longestWait);
  const left = await owner.selectFrom('board').select('id').where('id', 'in', all).execute();
  const kept = [...inUse, ...young].toSorted();
  expect(left.map(({ id }) => id).toSorted()).toEqual(kept);
  expect((await readdir(place.directory)).toSorted()).toEqual(kept);
  expect(logger.error).not.toHaveBeenCalled();
});

it('VWC-05 AK1: with a picture unused for 30 days should delete it and log the number only', async () => {
  const [picture, long] = [randomUUID(), new Date(Date.now() - 31 * 24 * 60 * 60_000)];
  const directory = join(place.directory, demoBoard);
  const file = join(directory, 'ab'.repeat(32));
  await mkdir(directory);
  await writeFile(file, 'picture');
  await utimes(file, long, long);
  await sql`
    insert into media
      (id, board_id, type, width, height, bytes, sha256, created_at, unused_since)
    values (${picture}::uuid, ${demoBoard}::uuid, 'image/png', 1, 1, 7,
      ${Buffer.from('ab'.repeat(32), 'hex')}, ${long}, ${long})
  `.execute(owner);

  start();

  await vi.waitFor(() => {
    expect(logger.log).toHaveBeenCalledWith('unused pictures deleted', { count: 1 });
    expect(logger.log).toHaveBeenCalledWith('picture files deleted', { count: 1 });
  }, longestWait);
  expect(await countRows(owner, 'media')).toBe(0);
  expect(existsSync(file)).toBe(false);
  expect(logger.error).not.toHaveBeenCalled();
});

it('BRD-04 AK1: with pictures nothing owns should delete them in the daily run', async () => {
  const [directory, long] = [join(place.directory, randomUUID()), new Date(0)];
  await mkdir(directory);
  await writeFile(join(directory, 'ab'.repeat(32)), 'picture');
  await utimes(directory, long, long);

  start();

  await vi.waitFor(() => {
    expect(logger.log).toHaveBeenCalledWith('pictures without an owner deleted', { count: 1 });
  }, longestWait);
  expect(existsSync(directory)).toBe(false);
  expect(logger.error).not.toHaveBeenCalled();
});

it('with a picture left half written long ago should delete it in the daily run', async () => {
  const [file, long] = [join(place.directory, `${randomUUID()}.part`), new Date(0)];
  await writeFile(file, 'half');
  await utimes(file, long, long);

  start();

  await vi.waitFor(() => {
    expect(logger.log).toHaveBeenCalledWith('unfinished picture files deleted', { count: 1 });
  }, longestWait);
  expect(existsSync(file)).toBe(false);
  expect(logger.error).not.toHaveBeenCalled();
});

it('BRD-05 AK2: with an order that is not justified should log the reason', async () => {
  await sql`
    insert into deletion_order (id, kind, target, ordered_at)
    values (gen_random_uuid(), 'board', ${demoBoard}::uuid, now())
  `.execute(owner);

  start();

  await vi.waitFor(() => {
    expect(logger.error).toHaveBeenCalledWith(
      'order refused',
      expect.objectContaining({ kind: 'board', reason: 'not_in_trash' }),
    );
  }, longestWait);
  expect(await countRows(owner, 'board')).toBe(2);
});

it('VWC-04 AK1: with an account whose time has come should delete it and log only the number', async () => {
  const account = accountOf('aylin');
  await sql`
    update account set blocked_at = now(), deletion_at = now() - interval '1 minute' where id = ${account}
  `.execute(owner);

  start();

  await vi.waitFor(() => {
    expect(logger.log).toHaveBeenCalledWith('accounts deleted', { count: 1 });
  }, longestWait);
  expect(JSON.stringify([logger.log.mock.calls, logger.error.mock.calls])).not.toContain(account);
});

it('VWC-04 AK1: with an account that cannot be deleted should log it once and go on', async () => {
  await sql`
    update account set blocked_at = now(), deletion_at = now() - interval '1 minute' where role = 'owner'
  `.execute(owner);
  start();
  await vi.waitFor(() => {
    expect(logger.error).toHaveBeenCalledWith('account deletion refused', { reason: 'last_owner' });
  }, longestWait);

  await sql`
    insert into deletion_order (id, kind, target, ordered_at)
    values (gen_random_uuid(), 'board', gen_random_uuid(), now())
  `.execute(owner);

  await vi.waitFor(() => {
    expect(logger.log).toHaveBeenCalledWith('order executed', expect.anything());
  }, longestWait);
  expect(logger.error).toHaveBeenCalledOnce();
});

it('with a database that fails for a while should go on afterwards', async () => {
  await sql`revoke select on retention_run from zukumi_keeper`.execute(owner);
  start();
  await vi.waitFor(() => {
    expect(logger.error).toHaveBeenCalledWith(
      'keeper interrupted',
      expect.objectContaining({ errorCode: '42501' }),
    );
  }, longestWait);

  await sql`grant select on retention_run to zukumi_keeper`.execute(owner);

  await vi.waitFor(() => {
    expect(logger.log).toHaveBeenCalledWith('retention completed', expect.anything());
  }, longestWait);
});

it('with the signal to end should stop at once', async () => {
  start();
  await vi.waitFor(() => {
    expect(logger.log).toHaveBeenCalled();
  }, longestWait);

  ending.abort();

  await expect(running).resolves.toBeUndefined();
});
