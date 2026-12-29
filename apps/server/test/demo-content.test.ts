import { boardDocumentSchema, plainText } from '@zukumi/model';
import { boardPageSchema } from '@zukumi/model/service';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createClock } from '../src/clock.ts';
import { demoAreas } from '../src/demo/demo-areas.ts';
import { demoLanguages } from '../src/demo/demo-board.ts';
import { createDemoAreas, createDemoContent, createTestPeople } from '../src/demo/demo-content.ts';
import { demoId } from '../src/identity/demo-persons.ts';
import { Client } from './support/client.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

let server: TestServer;

beforeAll(async () => {
  server = await startServer();
});

afterAll(async () => {
  await server.close();
});

it.each([
  ['en', 'Winter party in the yard', 'Who provides the electricity?'],
  ['de', 'Winterfest im Hof', 'Wer stellt den Strom?'],
])('BRD-07 AK2: with the language %s should offer a filled board', async (language, name, text) => {
  const client = await server.signIn('mira');
  const board = demoId(`board/${language}`);

  const { items } = await client.get('/api/boards', boardPageSchema);
  const { objects } = await client.get(`/api/boards/${board}/document`, boardDocumentSchema);

  expect(items.find(({ id }) => id === board)?.name).toBe(name);
  const shown = objects.flatMap(({ texts }) =>
    texts['text'] === undefined ? [] : [plainText(texts['text'].content)],
  );
  expect(shown).toContain(text);
});

it('BRD-07 AK1: with the demo board should show every kind of object and several authors', async () => {
  const client = await server.signIn('emil');

  const { objects } = await client.get(
    `/api/boards/${demoId('board/en')}/document`,
    boardDocumentSchema,
  );

  const authors = objects.flatMap(({ props }) => ('author' in props ? [props.author] : []));
  expect(new Set(objects.map(({ kind }) => kind))).toEqual(new Set(['note', 'text', 'shape']));
  expect(new Set(authors)).toEqual(
    new Set([accountOf('mira'), accountOf('jonas'), accountOf('aylin')]),
  );
});

it.each([
  ['mira', 'full'],
  ['jonas', 'edit'],
  ['aylin', 'edit'],
  ['lotte', 'comment'],
  ['emil', 'view'],
] as const)(
  'ZUG-02 AK4: with %s should have the right "%s" at the demo board',
  async (person, right) => {
    const client = await server.signIn(person);

    const { body } = await client.request('GET', `/api/boards/${demoId('board/en')}`);

    expect(body).toMatchObject({ right });
  },
);

it('BRD-07 AK1: with the boards of the local stack should open each of them, and add none twice', async () => {
  const client = await server.signIn('mira');

  const created = await createDemoAreas(server.database, createClock());
  const again = await createDemoAreas(server.database, createClock());

  expect([created, again]).toEqual([demoLanguages.length * demoAreas.length, 0]);
  const kinds = await Promise.all(
    demoAreas.map(async (area) => {
      const board = demoId(`board/de/${area}`);
      const { objects } = await client.get(`/api/boards/${board}/document`, boardDocumentSchema);
      return objects.map(({ kind }) => kind);
    }),
  );
  expect(kinds.flat()).toEqual(
    expect.arrayContaining([
      'connector',
      'frame',
      'table',
      'kanban',
      'mindmap_node',
      'lanes',
      'stack',
    ]),
  );
  const steps = await server.database
    .selectFrom('agenda_step')
    .select('id')
    .where('board_id', '=', demoId('board/de/workshop'))
    .execute();
  expect(steps.length).toBeGreaterThan(1);
});

it('BRD-07 AK2: with a second start should leave changed data alone', async () => {
  const client = await server.signIn('mira');
  const board = demoId('board/en');
  await client.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': '"1"' },
    body: { name: 'Renamed' },
  });
  await client.request('DELETE', `/api/boards/${board}/access/${accountOf('emil')}`);
  const read = () =>
    Promise.all([
      server.database.selectFrom('board').selectAll().orderBy('id').execute(),
      server.database.selectFrom('board_access').selectAll().orderBy('account_id').execute(),
      server.database.selectFrom('board_entry').select(['board_id', 'seq']).execute(),
      server.database.selectFrom('account').selectAll().orderBy('id').execute(),
    ]);
  const before = await read();

  const created = await createDemoContent(server.database, createClock());

  expect(created).toEqual([]);
  expect(await read()).toEqual(before);
});

it('with a person of a further organization should sign in only once the tests have created it', async () => {
  const signIn = () =>
    new Client(server.url).request('POST', '/auth/demo', { body: { person: 'mira-1' } });

  const before = await signIn();
  await createTestPeople(server.database, createClock());
  const after = await signIn();

  expect([before.status, after.status]).toEqual([400, 200]);
});

it('with a demo board deleted for good should not bring it back with another start', async () => {
  const board = demoId('board/de');
  await server.database
    .insertInto('deletion_order')
    .values({
      id: randomUUID(),
      kind: 'board',
      target: board,
      ordered_by: accountOf('mira'),
      ordered_at: createClock().now(),
    })
    .execute();
  await server.database.deleteFrom('board').where('id', '=', board).execute();

  await createDemoContent(server.database, createClock());

  const boards = server.database.selectFrom('board').select('id').where('id', '=', board);
  expect(await boards.execute()).toEqual([]);
});
