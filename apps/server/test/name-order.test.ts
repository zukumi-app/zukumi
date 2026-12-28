import { randomUUID } from 'node:crypto';
import { type Id, without } from '@zukumi/model';
import {
  boardPeopleSchema,
  compareNames,
  personPageSchema,
  projectsSchema,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { migrations } from '../src/database/migrations.ts';
import { migrate } from '../src/database/migrator.ts';
import { inNameOrder } from '../src/database/name-order.ts';
import { createDatabase } from './database.ts';
import { idIn, type Client } from './support/client.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const names = ['Zoe', 'Ödön', 'Łódź', 'Halle 10', 'Ärger', 'Halle 9', 'straße', 'Arbeit', 'O’Neil'];
let server: TestServer;
let aylin: Client;

beforeAll(async () => {
  server = await startServer();
  aylin = await server.signIn('aylin');
});

afterAll(async () => {
  await server.close();
});

/** How the accounts can be found, as the database describes it. */
async function indexesOfAccounts(database: Database): Promise<string[]> {
  const { rows } = await sql<{ definition: string }>`
    select indexdef as definition from pg_indexes where tablename = 'account'
  `.execute(database);
  return rows.map(({ definition }) => definition).toSorted();
}

/** Adds members with these names to the organization of the demo. */
async function addMembers(...added: string[]): Promise<Id[]> {
  const { organization_id } = await server.database
    .selectFrom('account')
    .select('organization_id')
    .where('id', '=', accountOf('aylin'))
    .executeTakeFirstOrThrow();
  const rows = added.map((name) => ({ id: randomUUID(), name }));
  await server.database
    .insertInto('account')
    .values(
      rows.map(({ id, name }) => ({
        id,
        organization_id,
        issuer: 'test',
        subject: id,
        display_name: name,
        color: 'ocean' as const,
        role: 'member' as const,
        created_at: new Date(),
      })),
    )
    .execute();
  return rows.map(({ id }) => id);
}

it('SPR-05 AK2: with a used database that has all other migrations should be like a new one afterwards', async () => {
  const database = connect(await createDatabase());
  await migrate(database, without(migrations, '0012_name_order'));
  await sql`
    with home as (
      insert into organization (id, name, default_language)
      values (gen_random_uuid(), 'Leihwerk', 'en') returning id
    )
    insert into account
      (id, organization_id, issuer, subject, display_name, color, role, created_at)
    select gen_random_uuid(), home.id, 'test', name, name, 'ocean', 'member', now()
    from home, unnest(${names}::text[]) as name
  `.execute(database);

  const applied = await migrate(database, migrations);

  const listed = await database
    .selectFrom('account')
    .select('display_name')
    .orderBy(inNameOrder('display_name'))
    .execute();
  const indexes = await indexesOfAccounts(database);
  await database.destroy();
  expect(applied).toEqual(['0012_name_order']);
  expect(listed.map((each) => each.display_name)).toEqual(names.toSorted(compareNames));
  expect(indexes).toEqual(await indexesOfAccounts(server.database));
});

it('SPR-05 AK2: with umlauts and numbers in names should order projects like the browser', async () => {
  const made = await aylin.request('POST', '/api/teams', {
    body: { name: 'Garden club', color: 'ocean', sign: 'leaf' },
  });
  const team = idIn(made);
  for (const name of names) {
    await aylin.request('POST', `/api/teams/${team}/projects`, { body: { name } });
  }

  const { projects } = await aylin.get(`/api/teams/${team}/projects`, projectsSchema);

  expect(projects.map(({ name }) => name)).toEqual(names.toSorted(compareNames));
});

it('SPR-05 AK2: with more people than fit on a page should continue in the same order', async () => {
  await addMembers(...Array.from(Array(120).keys(), (index) => `Person ${String(index + 1)}`));
  const first = await aylin.get('/api/accounts', personPageSchema);

  const second = await aylin.get(`/api/accounts?cursor=${first.next ?? ''}`, personPageSchema);

  const listed = [...first.items, ...second.items].map(({ name }) => name ?? '');
  expect(second.next).toBeNull();
  expect(new Set(listed).size).toBe(listed.length);
  expect(listed).toEqual(listed.toSorted(compareNames));
  expect(listed.indexOf('Person 10')).toBe(listed.indexOf('Person 9') + 1);
});

it('SPR-05 AK2: with people on a board should order them like everywhere else', async () => {
  const board = await aylin.createBoard();
  for (const member of await addMembers(...names)) await aylin.share(board, member, 'view');

  const { people } = await aylin.get(`/api/boards/${board}/people`, boardPeopleSchema);

  expect(people.map(({ name }) => name)).toEqual([...names, 'Aylin Torun'].toSorted(compareNames));
});
