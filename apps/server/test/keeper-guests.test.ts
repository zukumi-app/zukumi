import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { boardPeopleSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { Documents } from '../src/document/documents.ts';
import { runRetentionIfDue } from '../src/keeper/retention-run.ts';
import { newNote, transaction } from './support/changes.ts';
import { asKeeper, countRows, tablesWith } from './support/keeper.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const linkDays = 60;
const everything = ['share_link', 'share_link_use', 'guest', 'session'] as const;
let server: TestServer;
let keeper: Database;
let board: Id;
const guest = randomUUID();

beforeEach(async () => {
  server = await startServer();
  keeper = connect(asKeeper(server.databaseUrl));
  board = await (await server.signIn('aylin')).createBoard();
  await server.database.deleteFrom('session').execute();
  await addGuest();
});

afterEach(async () => {
  await keeper.destroy();
  await server.close();
});

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * 24 * 60 * 60_000);
}

/** A link for 60 days, used by an account and by a guest who has written a note and is still here. */
async function addGuest(): Promise<void> {
  const link = randomUUID();
  const [now, end] = [new Date(), daysFromNow(linkDays)];
  await sql`
    insert into share_link (id, board_id, token_hash, access_right, created_by, created_at, expires_at)
    values (${link}, ${board}, sha256('link'), 'edit', ${accountOf('aylin')}, ${now}, ${end})
  `.execute(server.database);
  await sql`
    insert into share_link_use (link_id, account_id, used_at)
    values (${link}, ${accountOf('jonas')}, ${now})
  `.execute(server.database);
  await sql`
    insert into guest (id, link_id, name, color, preferences, created_at, seen_at)
    values (${guest}, ${link}, 'Robin Falkenried', 'ocean', '{}', ${now}, ${now})
  `.execute(server.database);
  await sql`
    insert into session (token_hash, guest_id, created_at, expires_at)
    values (sha256('session'), ${guest}, ${now}, ${end})
  `.execute(server.database);
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  await copy.submit(guest, [transaction(newNote(randomUUID()))]);
  leave();
}

function countAll(): Promise<number[]> {
  return Promise.all(everything.map((table) => countRows(server.database, table)));
}

it('ZUG-06 AK5: with a link that ended 30 days ago should delete it with its guests and their names', async () => {
  const result = await runRetentionIfDue(keeper, daysFromNow(linkDays + 30.01));

  expect(result?.failures).toEqual([]);
  expect(result?.counts['share_links']).toBe(1);
  expect(await countAll()).toEqual([0, 0, 0, 0]);
  expect(await tablesWith(server.database, 'Falkenried')).toEqual([]);
});

it('ZUG-06 AK5: with a guest deleted should still tell that a guest has written the note', async () => {
  await runRetentionIfDue(keeper, daysFromNow(linkDays + 30.01));

  const { people } = await (
    await server.signIn('aylin')
  ).get(`/api/boards/${board}/people`, boardPeopleSchema);

  expect(people.find(({ id }) => id === guest)).toMatchObject({
    name: null,
    label: 'former_guest',
  });
});

it('VWC-05 AK1: with a link that ended less than 30 days ago should keep it and its guests', async () => {
  const result = await runRetentionIfDue(keeper, daysFromNow(linkDays + 29.99));

  // Sessions have a period of their own.
  expect(result?.counts['share_links']).toBe(0);
  expect((await countAll()).slice(0, 3)).toEqual([1, 1, 1]);
});

it.each([
  [33.01, 0],
  [32.99, 1],
])(
  'ZUG-06 AK5: with a link that nobody has used within three days should leave %d days later %d of it',
  async (days, left) => {
    const [now, end] = [new Date(), daysFromNow(365)];
    const id = randomUUID();
    await sql`
      insert into share_link
        (id, board_id, token_hash, access_right, created_by, created_at, expires_at, unused_until)
      values (
        ${id}, ${board}, sha256('unused'), 'edit', ${accountOf('aylin')}, ${now}, ${end},
        ${daysFromNow(3)}
      )
    `.execute(server.database);

    const result = await runRetentionIfDue(keeper, daysFromNow(days));

    const kept = await server.database.selectFrom('share_link').select('id').execute();
    expect(result?.failures).toEqual([]);
    expect(kept.filter((link) => link.id === id)).toHaveLength(left);
    // The link that somebody has used stays.
    expect(kept).toHaveLength(left + 1);
  },
);

it.each([
  [30.01, 0],
  [29.99, 1],
])(
  'VWC-05 AK1: with a guest away for %d days and the link still valid should leave %d session',
  async (days, left) => {
    await runRetentionIfDue(keeper, daysFromNow(days));

    expect(await countAll()).toEqual([1, 1, 1, left]);
  },
);

it.each([
  ['the names of guests', 'select name from guest'],
  ['what identifies a link', 'select token_hash from share_link'],
  ['who has created a link', 'select created_by from share_link'],
])('VWC-01 AK3: with the role of the keeper should not let it read %s', async (_case, query) => {
  const attempt = sql.raw(query).execute(keeper);

  await expect(attempt).rejects.toMatchObject({ code: '42501' });
});
