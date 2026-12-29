import type { Id } from '@zukumi/model';
import { meSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createClock } from '../src/clock.ts';
import { connect, type Database } from '../src/database/database.ts';
import { migrations } from '../src/database/migrations.ts';
import { migrate } from '../src/database/migrator.ts';
import { createDemoContent } from '../src/demo/demo-content.ts';
import { createDemoLinks } from '../src/demo/demo-links.ts';
import { createToken, hashOf } from '../src/identity/token.ts';
import { randomUUID } from 'node:crypto';
import { createDatabase } from './database.ts';
import { Client } from './support/client.ts';
import { accountOf, startServer } from './support/server.ts';

/** The last migration of version 0.1.2. */
const lastBefore = '0100_sealed_settings';
const hourMs = 60 * 60_000;

let databaseUrl: string;
let database: Database;

beforeEach(async () => {
  databaseUrl = await createDatabase();
  database = connect(databaseUrl);
  const before = Object.entries(migrations).filter(([name]) => name <= lastBefore);
  await migrate(database, Object.fromEntries(before));
  await createDemoContent(database, createClock());
  await createDemoLinks(database, createClock());
});

afterEach(async () => {
  await database.destroy();
});

interface Column {
  readonly table: string;
  readonly column: string;
}

async function columns(): Promise<Column[]> {
  const { rows } = await sql<Column>`
    select table_name as "table", column_name as "column"
    from information_schema.columns join information_schema.tables using (table_schema, table_name)
    where table_schema = 'public' and table_type = 'BASE TABLE' and table_name not like 'kysely%'
    order by table_name, ordinal_position
  `.execute(database);
  return rows;
}

/** Everything in these columns, by table. */
async function contentOf(known: readonly Column[]): Promise<Record<string, unknown[]>> {
  const content: Record<string, unknown[]> = {};
  for (const [table, parts = []] of Object.entries(Object.groupBy(known, (each) => each.table))) {
    const names = sql.join(parts.map(({ column }) => sql.ref(column)));
    const { rows } = await sql<{ row: unknown }>`
      select to_jsonb(part) as row from (select ${names} from ${sql.table(table)}) as part
      order by to_jsonb(part)::text
    `.execute(database);
    content[table] = rows.map(({ row }) => row);
  }
  return content;
}

it('with the data of 0.1.2 should keep every value through all later migrations', async () => {
  const known = await columns();
  const before = await contentOf(known);

  await migrate(database, migrations);

  expect(before['share_link']?.length).toBeGreaterThan(0);
  expect(await contentOf(known)).toEqual(before);
});

/** Cookie of a session that has been there since before the update. */
async function signedIn(account: Id): Promise<string> {
  const token = createToken();
  const now = Date.now();
  await database
    .insertInto('session')
    .values({
      token_hash: hashOf(token),
      account_id: account,
      created_at: new Date(now),
      expires_at: new Date(now + hourMs),
    })
    .execute();
  return `zukumi_session=${token}`;
}

/** The language at the account after each visit, every one with what its device remembers. */
async function languagesAfter(
  session: string,
  remembered: readonly (string | null)[],
): Promise<(string | null)[]> {
  const server = await startServer({ databaseUrl });
  const client = new Client(server.url);
  const languages: (string | null)[] = [];
  try {
    for (const language of remembered) {
      client.cookie = language === null ? session : `${session}; zukumi-language=${language}`;
      languages.push((await client.get('/api/me', meSchema)).preferences.language);
    }
    return languages;
  } finally {
    await server.close();
  }
}

it('with somebody signed in under 0.1.2 should keep them signed in after the update', async () => {
  const session = await signedIn(accountOf('mira'));
  await migrate(database, migrations);
  const server = await startServer({ databaseUrl });
  const client = new Client(server.url);
  client.cookie = session;

  try {
    const me = await client.get('/api/me', meSchema);

    expect(me.person.id).toBe(accountOf('mira'));
  } finally {
    await server.close();
  }
});

it.each([
  ['another language than the organisation should keep it for good', ['de', 'fr', null], 'de'],
  ['the language of the organisation should leave it at that', ['en', 'de', 'de'], null],
  ['no language should leave it to the organisation for good', [null, 'de', 'de'], null],
  ['a language nobody offers should leave it to the organisation', ['xx', 'de', 'de'], null],
])(
  'SPR-02 AK1: with an account from before the update and a device that remembers %s',
  async (_case, remembered, expected) => {
    const session = await signedIn(accountOf('mira'));
    await migrate(database, migrations);

    const languages = await languagesAfter(session, remembered);

    expect(languages).toEqual([expected, expected, expected]);
  },
);

it('SPR-02 AK1: with other settings chosen before the update should keep them beside the language', async () => {
  const session = await signedIn(accountOf('mira'));
  await database
    .insertInto('preference')
    .values({
      account_id: accountOf('mira'),
      data: JSON.stringify({ language: null, colorScheme: 'dark' }),
      updated_at: new Date(),
    })
    .execute();
  await migrate(database, migrations);

  const languages = await languagesAfter(session, ['de']);

  expect(languages).toEqual(['de']);
  const { data } = await database
    .selectFrom('preference')
    .select('data')
    .where('account_id', '=', accountOf('mira'))
    .executeTakeFirstOrThrow();
  expect(data).toEqual({ language: 'de', colorScheme: 'dark' });
});

it('SPR-02 AK1: with a language chosen before the update should never replace it', async () => {
  const session = await signedIn(accountOf('mira'));
  await database
    .insertInto('preference')
    .values({
      account_id: accountOf('mira'),
      data: JSON.stringify({ language: 'en' }),
      updated_at: new Date(),
    })
    .execute();
  await migrate(database, migrations);

  const languages = await languagesAfter(session, ['de', 'de']);

  expect(languages).toEqual(['en', 'en']);
});

it('SPR-02 AK1: with an account made after the update should not take the language of somebody else', async () => {
  await migrate(database, migrations);
  const { organization_id } = await database
    .selectFrom('account')
    .select('organization_id')
    .where('id', '=', accountOf('mira'))
    .executeTakeFirstOrThrow();
  const id = randomUUID();
  await database
    .insertInto('account')
    .values({
      id,
      organization_id,
      issuer: 'demo',
      subject: 'newcomer',
      display_name: 'Newcomer',
      color: 'ocean',
      role: 'member',
      created_at: new Date(),
    })
    .execute();
  const session = await signedIn(id);

  const languages = await languagesAfter(session, ['de', 'de']);

  expect(languages).toEqual([null, null]);
});
