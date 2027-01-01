import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import type { VersionKind } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { runRetentionIfDue } from '../src/keeper/retention-run.ts';
import { replayRecords } from '../src/recovery/replay.ts';
import { asKeeper, demoBoard } from './support/keeper.ts';
import { accountOf, createDemoDatabase } from './support/server.ts';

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

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60_000);
}

async function addVersion(kind: VersionKind, createdAt: Date, by: Id | null = null): Promise<Id> {
  const id = randomUUID();
  await owner
    .insertInto('board_version')
    .values({
      id,
      board_id: demoBoard,
      seq: 1,
      kind,
      name: kind === 'named' ? 'Milestone' : null,
      created_at: createdAt,
      created_by: by,
      objects: '[]',
    })
    .execute();
  return id;
}

async function versionsLeft(): Promise<Id[]> {
  const rows = await owner
    .selectFrom('board_version')
    .select('id')
    .orderBy('created_at', 'desc')
    .execute();
  return rows.map(({ id }) => id);
}

it('VWC-05 AK1: with old versions should delete them, but none with a name', async () => {
  const named = await addVersion('named', daysAgo(400));
  await addVersion('automatic', daysAgo(30.01));
  await addVersion('before_restore', daysAgo(30.01));
  const young = await addVersion('automatic', daysAgo(29.99));

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.failures).toEqual([]);
  expect(result?.counts['versions']).toBe(2);
  expect(await versionsLeft()).toEqual([young, named]);
});

it('VWC-05 AK2: with a shorter period of the organization should delete earlier', async () => {
  await owner.updateTable('organization').set({ automatic_version_days: 7 }).execute();
  await addVersion('automatic', daysAgo(7.01));
  const young = await addVersion('automatic', daysAgo(6.99));

  await runRetentionIfDue(keeper, new Date());

  expect(await versionsLeft()).toEqual([young]);
});

it('VWC-05 AK2: with a longer period since a version was deleted should delete it again after a recovery', async () => {
  await owner.updateTable('organization').set({ automatic_version_days: 7 }).execute();
  await addVersion('automatic', daysAgo(10));
  const backup = await owner.selectFrom('board_version').selectAll().execute();
  await runRetentionIfDue(keeper, new Date());
  await owner.updateTable('organization').set({ automatic_version_days: 30 }).execute();
  const records = await owner
    .selectFrom('recovery_record')
    .select(['id', 'source', 'key', 'change'])
    .where('source', '=', 'board_version')
    .execute();

  await owner
    .insertInto('board_version')
    .values(backup.map((version) => ({ ...version, objects: JSON.stringify(version.objects) })))
    .execute();
  const { failures } = await replayRecords(
    owner,
    records.map((record) => ({ ...record, at: new Date().toISOString() })),
  );

  expect(records).toHaveLength(1);
  expect(failures).toEqual([]);
  expect(await versionsLeft()).toEqual([]);
});

it('SVE-03 AK1: with more than a hundred unnamed versions of people should delete the oldest of these only', async () => {
  const oldest = await addVersion('automatic', daysAgo(3), accountOf('aylin'));
  const madeByServer = await addVersion('automatic', daysAgo(4));
  const named = await addVersion('named', daysAgo(2));
  for (let count = 0; count < 100; count += 1) {
    await addVersion('before_restore', daysAgo(1), accountOf('aylin'));
  }

  const result = await runRetentionIfDue(keeper, new Date());

  const left = await versionsLeft();
  expect(result?.counts['versions']).toBe(1);
  expect(left).toHaveLength(102);
  expect(left).toEqual(expect.arrayContaining([named, madeByServer]));
  expect(left).not.toContain(oldest);
});

it('VWC-05 AK1: with a version named during the run should keep it', async () => {
  const id = await addVersion('automatic', daysAgo(31));

  const { running } = await owner.transaction().execute(async (naming) => {
    await naming
      .updateTable('board_version')
      .set({ kind: 'named', name: 'Good start' })
      .where('id', '=', id)
      .execute();
    const run = runRetentionIfDue(keeper, new Date());
    await expect.poll(waitingForLock).toBe(1);
    // Wrapped, because the transaction would wait for the promise itself.
    return { running: run };
  });

  expect((await running)?.counts['versions']).toBe(0);
  expect(await versionsLeft()).toEqual([id]);
});

async function waitingForLock(): Promise<number> {
  const { rows } = await sql`
    select from pg_stat_activity
    where datname = current_database() and wait_event_type = 'Lock'
  `.execute(owner);
  return rows.length;
}
