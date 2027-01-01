import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { applicationRole, setRolePassword } from '../src/database/application-role.ts';
import { connect, type Database } from '../src/database/database.ts';
import { asApplication } from './database.ts';
import { createDemoDatabase } from './support/server.ts';

const permissionDenied = '42501';
let owner: Database;
let application: Database;

beforeAll(async () => {
  const databaseUrl = await createDemoDatabase();
  owner = connect(databaseUrl);
  application = connect(asApplication(databaseUrl));
});

afterAll(async () => {
  await Promise.all([owner.destroy(), application.destroy()]);
});

it.each([
  ['change the structure', 'alter table board add column hidden text'],
  ['remove a table', 'drop table board_entry'],
  ['create a table', 'create table own (id integer)'],
  ['change saved entries', "update board_entry set operations = '[]'"],
  ['remove saved entries', 'delete from board_entry'],
  ['empty the history of all boards', 'truncate board_entry'],
  ['give somebody another name', "update account set display_name = 'x'"],
  ['take over an identity', "update account set subject = 'x'"],
  ['create an account at will', 'insert into account default values'],
  ['name the first owner', "update organization set first_owner_email = 'x'"],
  ['delete an account', 'delete from account'],
  ['create an organization', 'insert into organization default values'],
  ['delete an organization', 'delete from organization'],
  ['pretend a migration has run', "delete from kysely_migration where name like '0001%'"],
  ['read the passwords of the database', 'select * from pg_authid'],
])('with the role of the running server should not let it %s', async (_case, statement) => {
  const attempt = sql.raw(statement).execute(application);

  await expect(attempt).rejects.toMatchObject({ code: permissionDenied });
});

it('with the history of the boards should only let it read and add', async () => {
  const { rows } = await sql<{ right: string }>`
    select "right" from unnest(array[
      'select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger', 'maintain'
    ]) as "right"
    where has_table_privilege(${applicationRole}, 'board_entry', "right")
      -- Some rights can also be granted for single columns.
      or "right" in ('select', 'insert', 'update', 'references')
        and has_any_column_privilege(${applicationRole}, 'board_entry', "right")
  `.execute(owner);

  expect(rows.map(({ right }) => right)).toEqual(['select', 'insert']);
});

it('with every table should not let it empty one at once', async () => {
  const { rows } = await sql<{ name: string; isAllowed: boolean }>`
    select relname as name, has_table_privilege(${applicationRole}, oid, 'truncate') as "isAllowed"
    from pg_class where relkind in ('r', 'p') and relnamespace = 'public'::regnamespace
  `.execute(owner);

  expect(rows.map(({ name }) => name)).toContain('board_entry');
  expect(rows.filter(({ isAllowed }) => isAllowed)).toEqual([]);
});

it('VWC-02 AK1: with each column of the organization should only let it change the settings', async () => {
  const { rows } = await sql<{ name: string }>`
    select column_name as name from information_schema.columns
    where table_schema = 'public' and table_name = 'organization'
  `.execute(owner);
  const changeable: string[] = [];

  for (const { name } of rows) {
    const column = sql.ref(name);
    const attempt = sql`update organization set ${column} = ${column}`.execute(application);
    const isAllowed = await attempt.then(
      () => true,
      (error: unknown) => {
        expect(error).toMatchObject({ code: permissionDenied });
        return false;
      },
    );
    if (isAllowed) changeable.push(name);
  }

  // A new setting needs its own grant.
  expect(changeable.toSorted()).toEqual(
    [
      'allowed_domains',
      'allows_guests',
      'allows_hiding_pointer',
      'automatic_version_days',
      'board_megabytes',
      'board_objects',
      'default_language',
      'deleted_object_days',
      'highest_link_right',
      'longest_link_days',
      'name',
      'organization_megabytes',
      'plugins',
      'trash_days',
      'version',
    ].toSorted(),
  );
});

it('with a password should store it encrypted, also if it contains quotes', async () => {
  await setRolePassword(owner, applicationRole, 'p\'a"ss\\word');

  const { rows } = await sql<{ password: string }>`
    select rolpassword as password from pg_authid where rolname = ${applicationRole}
  `.execute(owner);

  expect(rows[0]?.password).toMatch(/^SCRAM-SHA-256\$/);
});
