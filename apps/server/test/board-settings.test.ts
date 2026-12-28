import { randomUUID } from 'node:crypto';
import { emptyTextField, kinds, type Id } from '@zukumi/model';
import {
  boardDetailsSchema,
  insertedTemplateSchema,
  ownTemplateSchema,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { connect } from '../src/database/database.ts';
import { migrations } from '../src/database/migrations.ts';
import { migrate } from '../src/database/migrator.ts';
import { demoId } from '../src/identity/demo-persons.ts';
import { Documents } from '../src/document/documents.ts';
import { createDatabase } from './database.ts';
import type { Client } from './support/client.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

let server: TestServer;
let aylin: Client;
let jonas: Client;

beforeAll(async () => {
  server = await startServer();
  [aylin, jonas] = await Promise.all([server.signIn('aylin'), server.signIn('jonas')]);
});

beforeEach(() => {
  // Otherwise all tests together would save too often within one minute.
  server.advanceTime(60_000);
});

afterAll(async () => {
  await server.close();
});

function change(client: Client, board: Id, body: unknown, version = 1) {
  return client.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': `"${String(version)}"` },
    body,
  });
}

const detailsOf = (board: Id, client = aylin) =>
  client.get(`/api/boards/${board}`, boardDetailsSchema);

async function addNote(board: Id, assignee: Id | null = null): Promise<void> {
  const id = randomUUID();
  const props = { ...kinds.note.defaults(), x: 0, y: 0, order: 'V00000', author: null, assignee };
  const object = { id, kind: 'note', props, texts: { text: emptyTextField(id) } } as const;
  await server.app
    .get(Documents)
    .change(board, () => Promise.resolve({ operations: [{ op: 'put', object }], result: null }));
}

async function templateFrom(board: Id): Promise<Id> {
  const { body } = await aylin.request('POST', '/api/own-templates', {
    headers: { 'idempotency-key': randomUUID() },
    body: { board, frame: null, name: 'Start', audience: { type: 'personal' } },
  });
  return ownTemplateSchema.parse(body).id;
}

async function insert(client: Client, board: Id, template: Id): Promise<void> {
  const { body } = await client.request('POST', `/api/boards/${board}/own-templates/${template}`, {
    headers: { 'idempotency-key': randomUUID() },
  });
  insertedTemplateSchema.parse(body);
}

it('BRD-09 AK2: with a new board should not allow assigning', async () => {
  expect((await detailsOf(await aylin.createBoard())).allowsAssigning).toBe(false);
});

it('BRD-09 AK2: with a demo board, which shows people in charge, should allow assigning', async () => {
  expect((await detailsOf(demoId('board/en'))).allowsAssigning).toBe(true);
});

it('BRD-09 AK2: with assigning allowed should tell everybody on the board', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'view');

  const { status } = await change(aylin, board, { allowsAssigning: true });

  expect(status).toBe(200);
  expect(await detailsOf(board, jonas)).toMatchObject({ allowsAssigning: true, version: 2 });
});

it.each([
  ['assigning', { allowsAssigning: true }],
  ['the names on notes', { authorDisplay: 'always' }],
  ['the language', { language: 'de' }],
  ['who may export', { exportRight: 'edit' }],
  ['the start view', { startView: { center: { x: 1, y: 1 }, zoom: 1 } }],
  ['the name together with a setting', { name: 'Other', language: 'de' }],
])('BRD-09 AK1: with the right to edit should refuse to change %s', async (_case, body) => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  const before = await detailsOf(board);

  const { status } = await change(jonas, board, body);

  expect(status).toBe(403);
  expect(await detailsOf(board)).toEqual(before);
});

it('BRD-09 AK1: with the right to edit should still rename the board', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');

  const { status } = await change(jonas, board, { name: 'Other' });

  expect(status).toBe(200);
});

it.each([true, false])(
  'BRD-09 AK3: with a copy of a board that has assigning set to %s should keep that',
  async (allowsAssigning) => {
    const board = await aylin.createBoard();
    await change(aylin, board, { allowsAssigning });

    const { body } = await aylin.request('POST', `/api/boards/${board}/copies`, {
      headers: { 'idempotency-key': randomUUID() },
      body: { name: 'Copy', withVoteResults: false },
    });

    expect(boardDetailsSchema.parse(body).allowsAssigning).toBe(allowsAssigning);
  },
);

it('BRD-09 AK3: with a board started from a template should allow what its origin allows', async () => {
  const origin = await aylin.createBoard();
  await addNote(origin);
  await change(aylin, origin, { allowsAssigning: true });
  const template = await templateFrom(origin);
  const board = await aylin.createBoard();

  await insert(aylin, board, template);

  expect(await detailsOf(board)).toMatchObject({ allowsAssigning: true, version: 2 });
});

it('BRD-09 AK3: with a template put on a board in use should leave its settings alone', async () => {
  const origin = await aylin.createBoard();
  await addNote(origin);
  await change(aylin, origin, { allowsAssigning: true });
  const template = await templateFrom(origin);
  const board = await aylin.createBoard();
  await addNote(board);

  await insert(aylin, board, template);

  expect(await detailsOf(board)).toMatchObject({ allowsAssigning: false, version: 1 });
});

it('BRD-09 AK1, AK3: with the right to edit a new board should not change its settings with a template', async () => {
  const origin = await jonas.createBoard();
  await jonas.share(origin, accountOf('aylin'), 'full');
  await addNote(origin);
  await change(aylin, origin, { allowsAssigning: true });
  const template = await templateFrom(origin);
  const board = await jonas.createBoard();
  await jonas.share(board, accountOf('aylin'), 'edit');

  await insert(aylin, board, template);

  expect((await detailsOf(board)).allowsAssigning).toBe(false);
});

it('BRD-09 AK2: with boards from before should allow assigning only where somebody is assigned', async () => {
  const database = connect(await createDatabase());
  const earlier = Object.entries(migrations).filter(([name]) => name < '0095');
  await migrate(database, Object.fromEntries(earlier));
  const [organization, owner] = [randomUUID(), randomUUID()];
  await sql`
    insert into organization (id, name, default_language) values (${organization}, 'Club house', 'en')
  `.execute(database);
  await sql`
    insert into account
      (id, organization_id, issuer, subject, display_name, email, color, role, created_at)
    values (${owner}, ${organization}, 'demo', 'owner', 'Aylin Torun', 'owner@example.org', 'ocean',
      'member', now())
  `.execute(database);
  const [inSnapshot, inEntry, inText, nowhere] = Array.from({ length: 4 }, () => randomUUID());
  const ids = [inSnapshot, inEntry, inText, nowhere];
  await sql`
    insert into board (id, organization_id, owner_id, created_by, name, language, epoch)
    select added.id, ${organization}::uuid, ${owner}::uuid, ${owner}::uuid, 'Earlier', 'en', added.id
    from unnest(${ids}::uuid[]) as added (id)
  `.execute(database);
  const assigned = [{ props: { assignee: accountOf('jonas') } }];
  for (const [board, objects] of [
    [inSnapshot, assigned],
    [inText, [{ props: { assignee: null }, text: '"assignee": "nobody"' }]],
  ] as const) {
    await sql`
      insert into board_snapshot (board_id, seq, objects, created_at)
      values (${board}, 1, ${JSON.stringify(objects)}::jsonb, now())
    `.execute(database);
  }
  await sql`
    insert into board_entry (board_id, seq, transaction_id, operations, overruled, created_at)
    values (${inEntry}, 1, ${randomUUID()}, ${JSON.stringify(assigned)}::jsonb, '[]', now())
  `.execute(database);

  await migrate(database, migrations);

  const { rows } = await sql<{ id: Id; allowed: boolean }>`
    select id, allows_assigning as allowed from board where id = any(${ids}::uuid[])
  `.execute(database);
  await database.destroy();
  const allowed = new Map(rows.map((row) => [row.id, row.allowed]));
  expect(ids.map((id) => allowed.get(id ?? ''))).toEqual([true, true, false, false]);
});
