import { randomUUID } from 'node:crypto';
import { kinds, type Id } from '@zukumi/model';
import { boardPeopleSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { createLink, joinedGuest } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type Person, type TestServer } from './support/server.ts';

let server: TestServer;
let aylin: Client;

beforeAll(async () => {
  server = await startServer();
  aylin = await server.signIn('aylin');
});

afterAll(async () => {
  await server.close();
});

async function writeNote(board: Id, person: Person): Promise<void> {
  const { copy } = await server.app.get(Documents).follow(board, () => undefined);
  await copy.submit(accountOf(person), [transaction(newNote(randomUUID()))]);
}

async function namesFor(client: Client, board: Id): Promise<(string | null)[]> {
  const { people } = await client.get(`/api/boards/${board}/people`, boardPeopleSchema);
  return people.map(({ name }) => name);
}

it('NOT-07 AK1: with authors and people with access should name all of them once', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await aylin.share(board, accountOf('emil'), 'view');
  await writeNote(board, 'jonas');

  const names = await namesFor(aylin, board);

  expect(names).toEqual(['Aylin Torun', 'Emil Brandstetter', 'Jonas Perlich']);
});

it('NOT-07 AK1: with an author who has lost access should still name them', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await writeNote(board, 'jonas');
  await aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('jonas')}`);

  const names = await namesFor(aylin, board);

  expect(names).toEqual(['Aylin Torun', 'Jonas Perlich']);
});

it('NOT-07 AK1: with somebody in charge and a figure who have lost access should still name them', async () => {
  const board = await aylin.createBoard();
  const card = { ...kinds.card.defaults(), x: 0, y: 0, order: 'V00000' };
  const figure = { ...kinds.person_figure.defaults(), x: 0, y: 0, order: 'V00001' };
  await server.app.get(Documents).change(board, () =>
    Promise.resolve({
      operations: [
        {
          op: 'put',
          object: {
            id: randomUUID(),
            kind: 'card',
            props: {
              ...{ ...card, assignee: accountOf('jonas') },
              [`assignees/${accountOf('mira')}`]: { rank: 'V00000' },
            },
            texts: {},
          },
        },
        {
          op: 'put',
          object: {
            id: randomUUID(),
            kind: 'person_figure',
            props: { ...figure, person: accountOf('emil') },
            texts: {},
          },
        },
      ],
      result: null,
    }),
  );

  const names = await namesFor(aylin, board);

  expect(names).toEqual(['Aylin Torun', 'Emil Brandstetter', 'Jonas Perlich', 'Mira Sandhoff']);
});

it('ZUG-06 AK2: with a guest should name authors and owner but not who else has access', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('lotte'), 'edit');
  await aylin.share(board, accountOf('emil'), 'view');
  await aylin.share(board, accountOf('jonas'), 'edit');
  await writeNote(board, 'jonas');

  const names = await namesFor(await server.signIn('lotte'), board);

  expect(names).toEqual(['Aylin Torun', 'Jonas Perlich']);
});

it('ZUG-06 AK2: with a guest on the board should name who is present, but no address and nobody else', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await aylin.share(board, accountOf('emil'), 'edit');
  await server.database
    .updateTable('account')
    .set({ email: sql<string>`subject || '@example.org'` })
    .execute();
  const { token } = await createLink(aylin, board);
  const guest = await joinedGuest(server.url, token);
  const jonas = await LiveConnection.join(await server.signIn('jonas'), board);

  const connection = await LiveConnection.join(guest, board);

  await connection.until('the name of who is present', () =>
    JSON.stringify(connection.messages).includes('Jonas Perlich') ? true : undefined,
  );
  const answers = await Promise.all(
    ['', '/document', '/people', '/comments', '/workshop'].map((path) =>
      guest.request('GET', `/api/boards/${board}${path}`),
    ),
  );
  for (const { socket } of [jonas, connection]) socket.terminate();
  const learned = JSON.stringify([connection.messages, answers.map(({ body }) => body)]);
  expect(answers.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200]);
  expect(learned).not.toContain('Emil Brandstetter');
  expect(learned).not.toContain('@example.org');
});

it('ZUG-10 AK2: with no access should answer as if there was no board', async () => {
  const board = await aylin.createBoard();

  const { status } = await (
    await server.signIn('jonas')
  ).request('GET', `/api/boards/${board}/people`);

  expect(status).toBe(404);
});

it('NOT-07 AK1: with a new board should show authors when somebody points at a note', async () => {
  const board = await aylin.createBoard();

  const { body } = await aylin.request('GET', `/api/boards/${board}`);

  expect(body).toMatchObject({ authorDisplay: 'on_hover' });
});
