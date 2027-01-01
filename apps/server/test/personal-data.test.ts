import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { personalDataSections } from '../src/administration/personal-data.ts';
import { Documents } from '../src/document/documents.ts';
import { personColumns } from '../src/keeper/person-columns.ts';
import { newNote, newText, richText, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { dataFileSchema, dataPathOf } from './support/data-file.ts';
import { LiveConnection } from './support/live.ts';
import { hiddenNote, save, startRound } from './support/rounds.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';
import { saying, startThread } from './support/talk.ts';

const path = dataPathOf(accountOf('aylin'));
const notesSchema = z.array(
  z.object({ board: z.string(), text: z.string(), isDeleted: z.boolean() }),
);
let server: TestServer;
let mira: Client;
let aylin: Client;
let board: Id;

beforeAll(async () => {
  server = await startServer();
  mira = await server.signIn('mira');
  aylin = await server.signIn('aylin');
  board = await aylin.createBoard('Secret plans');
  await aylin.request('PATCH', '/api/me/preferences', {
    body: { colorScheme: 'dark', largerText: true, motion: 'reduced', singleKeyShortcuts: false },
  });
  await aylin.request('PUT', `/api/boards/${board}/visit`, {
    body: { view: { center: { x: 1, y: 2 }, zoom: 1 } },
  });
  await writeNote('aylin', 'My own thought');
  await writeNote('mira', 'Thought of somebody else');
  await startThread(aylin, board, saying('My own comment', accountOf('mira')));
  await startThread(mira, board, saying('Comment of somebody else', accountOf('aylin')));
});

afterAll(async () => {
  await server.close();
});

async function writeNote(person: 'aylin' | 'mira', text: string): Promise<void> {
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  const note = randomUUID();
  if (person === 'mira') await aylin.share(board, accountOf('mira'), 'edit');
  await copy.submit(accountOf(person), [transaction(newNote(note), newText(note, text))]);
  await copy.saveSnapshot();
  leave();
}

it('VWC-04 AK2: with the own account should give the person everything as a file', async () => {
  const { status, headers, body } = await aylin.request('GET', '/api/me/data');

  const { data, withheld } = dataFileSchema.parse(body);
  expect(status).toBe(200);
  expect(headers.get('content-disposition')).toBe('attachment; filename="zukumi-data.json"');
  expect(headers.get('cache-control')).toBe('no-store');
  expect(withheld).toBeUndefined();
  expect(Object.keys(data)).toEqual(personalDataSections.map(({ name }) => name));
  expect(data).toMatchObject({
    account: { id: accountOf('aylin'), name: 'Aylin Torun', role: 'member' },
    preferences: {
      colorScheme: 'dark',
      largerText: true,
      motion: 'reduced',
      singleKeyShortcuts: false,
    },
    ownBoards: [{ board }],
    visits: [{ board }],
    comments: { written: [{ board, body: [{ text: 'My own comment' }, { type: 'mention' }] }] },
    notifications: {
      received: [{ kind: 'mention', board, readAt: null }],
      caused: [{ kind: 'mention', board }],
    },
  });
  expect(data['boardNames']).toContainEqual({ board, name: 'Secret plans' });
  // There are also those on the demo boards.
  const written = notesSchema.parse(data['writtenNotes']).filter((note) => note.board === board);
  expect(written).toEqual([{ board, text: 'My own thought', isDeleted: false }]);
});

it('VWC-04 AK2: with the own data should reveal nothing others have written', async () => {
  const { body } = await aylin.request('GET', '/api/me/data');

  expect(JSON.stringify(body)).not.toMatch(/Thought of somebody else|Comment of somebody else/);
});

it('VWC-04 AK2: with a hidden note should give it to nobody but its writer', async () => {
  const connection = await LiveConnection.join(aylin, board);
  const { id: round } = await startRound(aylin, board);
  await save(connection, hiddenNote(round, { content: richText('Still hidden') }));

  const [own, other] = await Promise.all([
    aylin.request('GET', '/api/me/data'),
    mira.request('GET', '/api/me/data'),
  ]);

  connection.socket.terminate();
  expect(dataFileSchema.parse(own.body).data).toMatchObject({
    hiddenNotes: { notes: [{ round, text: 'Still hidden' }], finished: [] },
  });
  expect(JSON.stringify(other.body)).not.toContain('Still hidden');
});

it('VWC-04 AK4: with a file for the administration should leave private data out and say so', async () => {
  const { status, body } = await mira.request('GET', path);

  const { data, withheld } = dataFileSchema.parse(body);
  expect(status).toBe(200);
  expect(data).toMatchObject({ account: { name: 'Aylin Torun' } });
  // Not even that there is a personal board.
  expect(JSON.stringify(body)).not.toContain(board);
  expect(JSON.stringify(body)).not.toMatch(/Secret plans|My own thought|My own comment/);
  expect(JSON.stringify(body)).not.toMatch(/colorScheme|motion|singleKeyShortcuts/);
  expect(withheld).toEqual({
    sections: [
      'preferences',
      'sessions',
      'ownBoards',
      'createdBoards',
      'usedLinks',
      'facilitatedBoards',
      'hiddenContents',
      'boardEvents',
      'versions',
      'templates',
      'boardNames',
      'visits',
      'favorites',
      'accessRequests',
      'presenterNotes',
      'openVotes',
      'hiddenNotes',
      'reactions',
      'writtenNotes',
      'objectInfo',
      'assignments',
      'comments',
      'notifications',
      'mails',
    ],
    availableAt: '/api/me/data',
  });
  expect(Object.keys(data).filter((name) => withheld?.sections.includes(name) === true)).toEqual(
    [],
  );
});

it('VWC-01 AK1: with a file for the administration should record who has asked for it', async () => {
  await mira.request('GET', path);

  const event = await server.database
    .selectFrom('audit_event')
    .select(['actor_id', 'target_id'])
    .where('action', '=', 'account.data_exported')
    .executeTakeFirst();
  expect(event).toEqual({ actor_id: accountOf('mira'), target_id: accountOf('aylin') });
});

it('with an ordinary member should refuse the file about somebody else', async () => {
  const { status } = await aylin.request('GET', path);

  expect(status).toBe(403);
});

it('with too many files in a minute should make the person wait', async () => {
  const emil = await server.signIn('emil');
  for (let count = 0; count < 5; count += 1) await emil.request('GET', '/api/me/data');

  const { status } = await emil.request('GET', '/api/me/data');

  expect(status).toBe(429);
});

/** Guests have no account, and the rest says nothing the account does not say already. */
const leftOut = [
  'former_person.id',
  'guest.id',
  'guest.sealed',
  // The secret for asking the provider goes with its session and is given to nobody.
  'provider_grant.sealed_token',
  'provider_grant.session_hash',
  'session.guest_id',
  'session.token_hash',
];

it('VWC-04 AK2: with every column about a person should know in which section it appears', () => {
  const aboutPeople = Object.entries(personColumns)
    .filter(([, fate]) => fate !== 'no_person')
    .map(([column]) => column);

  const covered = [...personalDataSections.flatMap(({ columns }) => columns), ...leftOut];

  // A missing name is a new column. Add it to a section of the file or give a reason above.
  expect(covered.toSorted()).toEqual(aboutPeople.toSorted());
});
