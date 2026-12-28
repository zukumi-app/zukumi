import { existsSync } from 'node:fs';
import { sql } from 'kysely';
import { expect, it } from 'vitest';
import { connect } from '../src/database/database.ts';
import { migrations } from '../src/database/migrations.ts';
import { migrate } from '../src/database/migrator.ts';
import { eraseDueAccounts } from '../src/keeper/erase-account.ts';
import { createDatabase } from './database.ts';
import { accountOf } from './support/server.ts';
import {
  addPicture,
  addTeam,
  aMinuteAgo,
  application,
  columnsNaming,
  columnsToErase,
  exists,
  host,
  keeper,
  order,
  owner,
  person,
  personalBoard,
  prepareTests,
} from './keeper-accounts-setup.ts';

prepareTests();

async function waitingForLock(): Promise<number> {
  const { rows } = await sql`
    select from pg_stat_activity
    where datname = current_database() and wait_event_type = 'Lock'
  `.execute(owner);
  return rows.length;
}

it('VWC-04 AK1: with the other owner leaving the team at the same moment should refuse', async () => {
  const team = await addTeam([person, accountOf('jonas')]);
  await order(aMinuteAgo());

  const { running } = await application.transaction().execute(async (leaving) => {
    await sql`select from team where id = ${team} for no key update`.execute(leaving);
    await sql`
      delete from team_member where team_id = ${team} and account_id = ${accountOf('jonas')}
    `.execute(leaving);
    const deletion = eraseDueAccounts(keeper, new Date());
    await expect.poll(waitingForLock).toBe(1);
    return { running: deletion };
  });

  expect(await running).toMatchObject({ erased: 0, failures: [{ code: 'last_team_owner' }] });
});

it('VWC-04 AK1: with a team that nobody else owns any more should refuse', async () => {
  await addTeam([person]);
  await order(aMinuteAgo());

  const result = await eraseDueAccounts(keeper, new Date());

  expect(result).toMatchObject({ erased: 0, failures: [{ code: 'last_team_owner' }] });
  expect(await exists('account', person)).toBe(true);
});

it('VWC-04 AK3: with the time not reached should keep the account', async () => {
  const now = new Date();
  await order(new Date(now.getTime() + 1));

  const result = await eraseDueAccounts(keeper, now);

  expect(result).toEqual({ erased: 0, failures: [] });
  expect(await exists('account', person)).toBe(true);
});

it('VWC-04 AK3: with the clock of the keeper ahead should not delete an account too early', async () => {
  const later = new Date(Date.now() + 60 * 60_000);
  await order(later);

  const result = await eraseDueAccounts(keeper, new Date(later.getTime() + 1));

  expect(result).toMatchObject({ erased: 0, failures: [{ code: '42501' }] });
  expect(await exists('account', person)).toBe(true);
});

it('VWC-04 AK3: with the deletion taken back should keep the account and its boards', async () => {
  await order(aMinuteAgo());
  await order(null);

  const result = await eraseDueAccounts(keeper, new Date());

  expect(result.erased).toBe(0);
  expect(await exists('board', personalBoard)).toBe(true);
});

it('VWC-04 AK3: with the deletion taken back at the same moment should keep the account', async () => {
  await order(aMinuteAgo());

  const { running } = await application.transaction().execute(async (transaction) => {
    await transaction
      .updateTable('account')
      .set({ deletion_at: null })
      .where('id', '=', person)
      .execute();
    const deletion = eraseDueAccounts(keeper, new Date());
    await expect.poll(waitingForLock).toBe(1);
    // Wrapped, because the transaction would wait for the promise itself.
    return { running: deletion };
  });

  expect(await running).toEqual({ erased: 0, failures: [] });
  expect(await columnsNaming(person)).toEqual(columnsToErase);
});

it('VWC-04 AK4: with a board handed over at the same moment should keep it', async () => {
  const picture = await addPicture(personalBoard);
  await order(aMinuteAgo());

  const { running } = await application.transaction().execute(async (transaction) => {
    await sql`select from account where id = ${person} for no key update`.execute(transaction);
    await transaction
      .updateTable('board')
      .set({ owner_id: host })
      .where('id', '=', personalBoard)
      .execute();
    const deletion = eraseDueAccounts(keeper, new Date());
    await expect.poll(waitingForLock).toBe(1);
    return { running: deletion };
  });

  expect((await running).erased).toBe(1);
  expect(await exists('board', personalBoard)).toBe(true);
  expect(existsSync(picture)).toBe(true);
});

it('VWC-04 AK1: with the last owner of the organization should refuse', async () => {
  await order(aMinuteAgo(), host);

  const result = await eraseDueAccounts(keeper, new Date());

  expect(result).toMatchObject({ erased: 0, failures: [{ code: 'last_owner' }] });
  expect(await exists('account', host)).toBe(true);
});

it('VWC-04 AK1: with one account that cannot be deleted should delete the others', async () => {
  await order(new Date(Date.now() - 1000), host);
  await order(aMinuteAgo());

  const result = await eraseDueAccounts(keeper, new Date());

  expect(result).toMatchObject({ erased: 1, failures: [{ code: 'last_owner' }] });
  expect(await exists('account', person)).toBe(false);
});

it('VWC-04 AK1: with the database failing halfway should keep everything for later', async () => {
  const picture = await addPicture(personalBoard);
  await order(aMinuteAgo());
  await sql`revoke insert on audit_event from zukumi_keeper`.execute(owner);

  const result = await eraseDueAccounts(keeper, new Date());

  expect(result).toMatchObject({ erased: 0, failures: [{ code: '42501' }] });
  expect(await columnsNaming(person)).toEqual(columnsToErase);
  expect(await exists('board', personalBoard)).toBe(true);
  expect(existsSync(picture)).toBe(true);
});

it('VWC-01 AK1: with an account deleted should record it without naming anybody else', async () => {
  await order(aMinuteAgo());

  await eraseDueAccounts(keeper, new Date());

  const events = await owner
    .selectFrom('audit_event')
    .select(['action', 'actor_id', 'target_id', 'before', 'after'])
    .execute();
  expect(events).toEqual([
    { action: 'account.deleted', actor_id: null, target_id: person, before: null, after: null },
  ]);
});

it('VWC-01 AK3: with any other entry the keeper should not be able to add it', async () => {
  const adding = sql`
    insert into audit_event (id, happened_at, action, target_type)
    values (gen_random_uuid(), now(), 'account.blocked', 'account')
  `.execute(keeper);

  await expect(adding).rejects.toMatchObject({ code: '42501' });
});

it.each(['display_name', 'email', 'subject'])(
  'VWC-04 AK1: with the %s of accounts the keeper should not be able to read it',
  async (column) => {
    const reading = sql`select ${sql.ref(column)} from account`.execute(keeper);

    await expect(reading).rejects.toMatchObject({ code: '42501' });
  },
);

it('VWC-04 AK3: with a deletion ordered before deletions were carried out should take it back and leave the account blocked', async () => {
  const database = connect(await createDatabase());
  const before = Object.fromEntries(
    Object.entries(migrations).filter(([name]) => name !== '0071_erase_accounts'),
  );
  await migrate(database, before);
  await sql`
    with home as (
      insert into organization (id, name, default_language)
      values (gen_random_uuid(), 'Werkhof', 'en') returning id
    )
    insert into account
      (id, organization_id, issuer, subject, display_name, color, role, created_at, blocked_at, deletion_at)
    select gen_random_uuid(), id, 'demo', name, name, 'berry', 'member', now(), now(), deletion_at
    from home cross join (values
      ('ordered', now() - interval '3 days'), ('only blocked', null)
    ) as given (name, deletion_at)
  `.execute(database);

  await migrate(database, migrations);

  const { rows } = await sql`
    select subject, deletion_at, blocked_at is not null as "isBlocked" from account order by subject
  `.execute(database);
  await database.destroy();
  expect(rows).toEqual([
    { subject: 'only blocked', deletion_at: null, isBlocked: true },
    { subject: 'ordered', deletion_at: null, isBlocked: true },
  ]);
});
