import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { recoverySources, withoutRecovery } from '../src/recovery/recovery-sources.ts';
import { countRows } from './support/keeper.ts';
import { accountOf, createDemoDatabase } from './support/server.ts';

const permissionDenied = '42501';
let owner: Database;
let backup: Database;

beforeAll(async () => {
  const databaseUrl = await createDemoDatabase();
  owner = connect(databaseUrl);
  const url = new URL(databaseUrl);
  url.username = 'zukumi_backup';
  backup = connect(url.href);
});

afterAll(async () => {
  await Promise.all([owner.destroy(), backup.destroy()]);
});

it('with every table should know whether its deletions have to be repeated', async () => {
  const { rows } = await sql<{ name: string }>`
    select table_name as name from information_schema.tables where table_schema = 'public'
  `.execute(owner);

  // A missing name is a new table. Decide whether something deleted or withdrawn there may come back
  // with a backup. If not, it needs a trigger and a place among the sources.
  expect(rows.map(({ name }) => name).toSorted()).toEqual(
    [...Object.keys(recoverySources), ...Object.keys(withoutRecovery)].toSorted(),
  );
});

it('with every source should have triggers for the same columns', async () => {
  const { rows } = await sql<{ table: string; name: string; given: string }>`
    select tgrelid::regclass::text as table, tgname as name, encode(tgargs, 'escape') as given
    from pg_trigger where tgname in ('record_deletion', 'record_change', 'record_given')
  `.execute(owner);

  const expected = Object.entries(recoverySources).flatMap(([table, { key, columns, leadsTo }]) =>
    [
      'record_deletion',
      ...(columns.length > 0 ? ['record_change'] : []),
      ...(leadsTo === undefined ? [] : ['record_given']),
    ].map((name) => ({
      ...{ table, name },
      given: [key.join(','), columns.join(','), ''].join('\\000'),
    })),
  );
  const order = (list: readonly { table: string; name: string }[]) =>
    list.toSorted((a, b) => (`${a.table} ${a.name}` < `${b.table} ${b.name}` ? -1 : 1));
  expect(order(rows)).toEqual(order(expected));
});

it('with a period nobody can change should be the only case where the keeper notes no deletion', async () => {
  const { rows } = await sql<{ table: string }>`
    select tgrelid::regclass::text as table from pg_trigger
    where tgname = 'record_deletion' and pg_get_triggerdef(oid) like '%zukumi_keeper%'
  `.execute(owner);

  expect(rows.map(({ table }) => table).toSorted()).toEqual(['guest', 'share_link']);
});

it('with a board deleted should note the board alone and not what goes with it', async () => {
  await sql`delete from recovery_record`.execute(owner);
  const board = await owner.selectFrom('board').select('id').limit(1).executeTakeFirstOrThrow();

  await owner.deleteFrom('board').where('id', '=', board.id).execute();

  const records = await owner.selectFrom('recovery_record').select(['source', 'key']).execute();
  expect(records).toEqual([{ source: 'board', key: { id: board.id } }]);
});

it('with a temporary table of the same name should still note it in the list', async () => {
  await sql`delete from recovery_record`.execute(owner);

  await owner.connection().execute(async (connection) => {
    await sql`create temporary table recovery_record (like public.recovery_record)`.execute(
      connection,
    );
    await sql`update account set role = 'guest' where id = ${accountOf('emil')}::uuid`.execute(
      connection,
    );
    await sql`drop table pg_temp.recovery_record`.execute(connection);
  });

  expect(await countRows(owner, 'recovery_record')).toBe(1);
});

it('with changes that give or take no rights should note nothing', async () => {
  await sql`delete from recovery_record`.execute(owner);

  await sql`update board set seq = seq + 1, name = 'New name'`.execute(owner);
  await sql`update account set role = role`.execute(owner);

  expect(await countRows(owner, 'recovery_record')).toBe(0);
});

it('with a role changed should note the new values', async () => {
  await sql`delete from recovery_record`.execute(owner);

  await sql`
    update account set role = 'guest' where id = ${accountOf('jonas')}::uuid
  `.execute(owner);

  const records = await owner
    .selectFrom('recovery_record')
    .select(['source', 'key', 'change'])
    .execute();
  expect(records).toEqual([
    {
      source: 'account',
      key: { id: accountOf('jonas') },
      change: { role: 'guest', blocked_at: null, deletion_at: null },
    },
  ]);
});

it.each([
  ['change a board', "update board set name = 'x'"],
  ['delete a board', 'delete from board'],
  ['delete an audit event', 'delete from audit_event'],
  [
    'add to the list',
    "insert into recovery_record (happened_at, source, key) values (now(), 'x', '{}')",
  ],
  ['create a table', 'create table own (id integer)'],
])('with the role for backups should not let it %s', async (_case, statement) => {
  const attempt = sql.raw(statement).execute(backup);

  await expect(attempt).rejects.toMatchObject({ code: permissionDenied });
});
