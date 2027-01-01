import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { runRetentionIfDue } from '../src/keeper/retention-run.ts';
import { asKeeper, demoBoard } from './support/keeper.ts';
import { accountOf, createDemoDatabase } from './support/server.ts';

let owner: Database;
let keeper: Database;

beforeEach(async () => {
  const databaseUrl = await createDemoDatabase();
  owner = connect(databaseUrl);
  keeper = connect(asKeeper(databaseUrl));
  await sql`
    update board set last_used_month = date_trunc('month', now() at time zone 'UTC')
  `.execute(owner);
});

afterEach(async () => {
  await Promise.all([owner.destroy(), keeper.destroy()]);
});

/** The last use was in the month that many months ago, and the notice came that many days ago. */
async function leaveUnused(months: number, noticeDays: number | null = null): Promise<void> {
  await sql`
    update board set
      last_used_month =
        date_trunc('month', now() at time zone 'UTC') - make_interval(months => ${months}::int),
      unused_notice_at = now() - make_interval(days => ${noticeDays}::int)
    where id = ${demoBoard}::uuid
  `.execute(owner);
}

async function stateOfBoard(): Promise<{ isTrashed: boolean; isTold: boolean }> {
  const { rows } = await sql<{ isTrashed: boolean; isTold: boolean }>`
    select trashed_at is not null as "isTrashed", unused_notice_at is not null as "isTold"
    from board where id = ${demoBoard}::uuid
  `.execute(owner);
  const [state] = rows;
  if (state === undefined) throw new Error('The board is gone');
  return state;
}

async function notices(): Promise<unknown[]> {
  return owner
    .selectFrom('notification')
    .select(['person_id', 'kind', 'board_id', 'actor_id'])
    .execute();
}

it('VWC-05 AK1: with a board unused for 24 months should tell the owner and leave it there', async () => {
  await leaveUnused(25);

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.failures).toEqual([]);
  expect(result?.counts['unused_boards']).toBe(0);
  expect(await stateOfBoard()).toEqual({ isTrashed: false, isTold: true });
  expect(await notices()).toEqual([
    { person_id: accountOf('mira'), kind: 'board_unused', board_id: demoBoard, actor_id: null },
  ]);
});

it('VWC-05 AK1: with an unused board of a team should tell all its owners and nobody else', async () => {
  const team = randomUUID();
  await sql`
    insert into team (id, organization_id, name, color, sign, created_at)
    select ${team}::uuid, organization_id, 'Workshop', 'berry', 'leaf', now()
    from board where id = ${demoBoard}::uuid
  `.execute(owner);
  await sql`
    insert into team_member (team_id, account_id, role) values
      (${team}, ${accountOf('jonas')}, 'owner'),
      (${team}, ${accountOf('aylin')}, 'owner'),
      (${team}, ${accountOf('emil')}, 'member')
  `.execute(owner);
  await sql`
    update board set owner_id = null, team_id = ${team}, member_default = 'edit'
    where id = ${demoBoard}::uuid
  `.execute(owner);
  await leaveUnused(25);

  const result = await runRetentionIfDue(keeper, new Date());

  const told = await owner.selectFrom('notification').select('person_id').execute();
  expect(result?.failures).toEqual([]);
  expect(told.map(({ person_id }) => person_id).toSorted()).toEqual(
    [accountOf('jonas'), accountOf('aylin')].toSorted(),
  );
  expect(await stateOfBoard()).toEqual({ isTrashed: false, isTold: true });
});

it('VWC-05 AK1: with more unused boards than fit in one portion should tell about all in one night', async () => {
  await sql`
    insert into board
      (id, organization_id, owner_id, created_by, creation_key, name, language, epoch,
        last_used_month)
    select gen_random_uuid(), organization_id, owner_id, created_by, gen_random_uuid(), 'Old', 'en',
      gen_random_uuid(), date_trunc('month', now() at time zone 'UTC') - interval '25 months'
    from board cross join generate_series(1, 2001)
    where board.id = ${demoBoard}::uuid
  `.execute(owner);

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.failures).toEqual([]);
  expect(await notices()).toHaveLength(2001);
});

it('VWC-05 AK1: with a board unused for less than 24 months should tell nobody', async () => {
  await leaveUnused(24);

  await runRetentionIfDue(keeper, new Date());

  expect(await stateOfBoard()).toEqual({ isTrashed: false, isTold: false });
  expect(await notices()).toEqual([]);
});

it('VWC-05 AK1: with a board nobody has opened should count from the month it was made', async () => {
  const { rows } = await sql<{ isThisMonth: boolean }>`
    insert into board
      (id, organization_id, owner_id, created_by, creation_key, name, language, epoch)
    select gen_random_uuid(), organization_id, owner_id, created_by, gen_random_uuid(), 'New', 'en',
      gen_random_uuid()
    from board where id = ${demoBoard}::uuid
    returning last_used_month = date_trunc('month', now() at time zone 'UTC') as "isThisMonth"
  `.execute(owner);

  expect(rows).toEqual([{ isThisMonth: true }]);
});

it('VWC-05 AK1: with a notice 90 days ago should put the board into the trash', async () => {
  await leaveUnused(28, 91);

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.failures).toEqual([]);
  expect(result?.counts).toMatchObject({ unused_boards: 1, boards: 0 });
  expect(await stateOfBoard()).toEqual({ isTrashed: true, isTold: false });
});

it('VWC-05 AK1: with a notice less than 90 days ago should wait and not tell again', async () => {
  await leaveUnused(28, 89);

  await runRetentionIfDue(keeper, new Date());

  expect(await stateOfBoard()).toEqual({ isTrashed: false, isTold: true });
  expect(await notices()).toEqual([]);
});

it('VWC-05 AK1: with the board used after the notice should keep it and forget the notice', async () => {
  await leaveUnused(0, 91);

  await runRetentionIfDue(keeper, new Date());

  expect(await stateOfBoard()).toEqual({ isTrashed: false, isTold: false });
});

it('VWC-05 AK1: with the board brought back from the trash should tell the owner again first', async () => {
  await leaveUnused(28, 91);
  await runRetentionIfDue(keeper, new Date());
  await sql`update board set trashed_at = null`.execute(owner);
  await sql`delete from retention_run`.execute(owner);

  await runRetentionIfDue(keeper, new Date());

  expect(await stateOfBoard()).toEqual({ isTrashed: false, isTold: true });
  expect(await notices()).toHaveLength(1);
});

it('VWC-05 AK1: with somebody opening the board during the run should keep it', async () => {
  await leaveUnused(28, 91);

  const { running } = await owner.transaction().execute(async (opening) => {
    await sql`
      update board set last_used_month = date_trunc('month', now() at time zone 'UTC')
      where id = ${demoBoard}::uuid
    `.execute(opening);
    const run = runRetentionIfDue(keeper, new Date());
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
    return { running: run };
  });

  expect((await running)?.counts['unused_boards']).toBe(0);
  expect((await stateOfBoard()).isTrashed).toBe(false);
});

it.each([
  ['nobody was told', 28, null],
  ['the notice is too young', 28, 89],
  ['the board is in use', 0, 91],
])(
  'VWC-05 AK1: with a keeper that is wrong because %s should be refused',
  async (_case, months, days) => {
    await leaveUnused(months, days);

    const attempt = sql`
    update board set trashed_at = now() where id = ${demoBoard}::uuid
  `.execute(keeper);

    await expect(attempt).rejects.toMatchObject({ code: '42501' });
  },
);

it('BRD-05 AK1: with a board in the trash the keeper should not be able to take it out', async () => {
  await sql`update board set trashed_at = now()`.execute(owner);

  const attempt = sql`update board set trashed_at = null`.execute(keeper);

  await expect(attempt).rejects.toMatchObject({ code: '42501' });
});
