import { randomUUID } from 'node:crypto';
import {
  boardDocumentSchema,
  idSchema,
  type Id,
  type Operation,
  type Ranked,
  without,
} from '@zukumi/model';
import { accessRequestsSchema } from '@zukumi/model/service';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { Documents } from '../src/document/documents.ts';
import { newNote, newText, textOf, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { dataFileSchema, type DataFile } from './support/data-file.ts';
import { acceptLink, createLink } from './support/guests.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

let own: TestServer;
let owner: Client;
let reader: Client;
let visitor: Client;

beforeAll(async () => {
  own = await startServer();
  [owner, reader, visitor] = await Promise.all([
    own.signIn('mira'),
    own.signIn('aylin'),
    own.signIn('lotte'),
  ]);
});

/** Counts per minute, and every test asks for a file. */
beforeEach(() => {
  own.advanceTime(61_000);
});

afterAll(async () => {
  await own.close();
});

async function fileOf(client: Client): Promise<DataFile & { words: string }> {
  const { body } = await client.request('GET', '/api/me/data');
  return { ...dataFileSchema.parse(body), words: JSON.stringify(body) };
}

/** As the owner. Answers with the id of what has been made. */
async function ask(method: string, target: string, body?: object): Promise<Id> {
  const answer = await owner.request(method, target, {
    headers: { 'idempotency-key': randomUUID(), 'if-match': '"1"' },
    ...(body !== undefined && { body }),
  });
  if (answer.status >= 300) throw new Error(`${target} failed with ${String(answer.status)}`);
  const made = z.object({ id: idSchema }).safeParse(answer.body);
  return made.success ? made.data.id : '';
}

const createTeam = (): Promise<Id> =>
  ask('POST', '/api/teams', { name: 'Club', color: 'ocean', sign: 'leaf' });

/** In a team of its own, with this right for the person. */
async function projectFor(person: 'aylin' | 'lotte', name: string, right: string): Promise<Id> {
  const project = await ask('POST', `/api/teams/${await createTeam()}/projects`, { name });
  await ask('PUT', `/api/projects/${project}/access/${accountOf(person)}`, { right });
  return project;
}

async function submit(place: Id, person: 'aylin' | 'mira', ...changes: Operation[]): Promise<void> {
  await submitOnly(place, person, ...changes);
  const { copy, leave } = await own.app.get(Documents).follow(place, () => undefined);
  await copy.saveSnapshot();
  leave();
}

/** The snapshot stays as it was. */
async function submitOnly(
  place: Id,
  person: 'aylin' | 'mira',
  ...changes: Operation[]
): Promise<void> {
  const { copy, leave } = await own.app.get(Documents).follow(place, () => undefined);
  await copy.submit(accountOf(person), [transaction(...changes)]);
  leave();
}

const write = (place: Id, note: Id, text: string): Promise<void> =>
  submit(place, 'aylin', newNote(note), newText(note, text));

const notesSchema = z.array(z.looseObject({ board: idSchema }));
const objectsSchema = z.array(z.looseObject({ board: idSchema, id: idSchema }));
const membershipsSchema = z.object({ projects: z.array(z.looseObject({ project: idSchema })) });
const requestsSchema = z.array(z.looseObject({ askedAt: z.string() }));

const notesOn = ({ data }: DataFile, place: Id) =>
  notesSchema.parse(data['writtenNotes']).filter(({ board }) => board === place);
const projectsIn = ({ data }: DataFile, project: Id) =>
  membershipsSchema.parse(data['teams']).projects.filter((entry) => entry.project === project);

it('VWC-04 AK2, ZUG-10 AK2: with somebody shut out of a board should give its id and the right, but neither its name nor a later one', async () => {
  const closed = await owner.createBoard('Quarzgarten');
  await owner.share(closed, accountOf('aylin'), 'none');
  await ask('PATCH', `/api/boards/${closed}`, { name: 'Moosgarten' });

  const { data, words } = await fileOf(reader);

  expect(data['access']).toContainEqual({ board: closed, right: 'none' });
  expect(words).not.toMatch(/Quarzgarten|Moosgarten/);
});

it('VWC-04 AK2, ZUG-10 AK2: with somebody shut out of a project should give its id and the right, but neither its name nor a later one', async () => {
  const project = await projectFor('aylin', 'Zwirbelkranz', 'none');
  await ask('PATCH', `/api/projects/${project}`, { name: 'Zwirbelbaum' });

  const file = await fileOf(reader);

  expect(projectsIn(file, project)).toEqual([{ project, right: 'none' }]);
  expect(file.words).not.toMatch(/Zwirbelkranz|Zwirbelbaum/);
});

it('VWC-04 AK2: with somebody who may read in a project should still name it', async () => {
  const project = await projectFor('aylin', 'Spring', 'view');

  const file = await fileOf(reader);

  expect(projectsIn(file, project)).toEqual([{ project, name: 'Spring', right: 'view' }]);
});

it('VWC-04 AK2, ZUG-06 AK2: with a guest of the organization should not name a project, even with an entry there', async () => {
  const project = await projectFor('lotte', 'Leihregal', 'edit');

  const file = await fileOf(visitor);

  expect(projectsIn(file, project)).toEqual([{ project, right: 'edit' }]);
  expect(file.words).not.toContain('Leihregal');
});

it('VWC-04 AK2: with access withdrawn should count the own notes, also after others have changed them, and say what is missing', async () => {
  const [left, note] = [await owner.createBoard('Leihwerk'), randomUUID()];
  await owner.share(left, accountOf('aylin'), 'edit');
  await write(left, note, 'Mondlampe');
  const before = await fileOf(reader);
  await ask('DELETE', `/api/boards/${left}/access/${accountOf('aylin')}`);
  const { objects } = await owner.get(`/api/boards/${left}/document`, boardDocumentSchema);
  const written = textOf(objects.find(({ id }) => id === note));
  await submit(left, 'mira', newText(note, 'Sonnenlampe', written));

  const after = await fileOf(reader);

  expect(notesOn(before, left)).toMatchObject([{ text: 'Mondlampe' }]);
  expect(notesOn(after, left)).toEqual([{ board: left, notes: 1 }]);
  expect(after.withoutAccess).toEqual({
    missing: [
      ...['boardNames', 'projectNames', 'noteTexts'],
      ...['accessRequestAnswers', 'accessRequestNotifications'],
    ],
    askAt: 'administration',
  });
  expect(after.words).not.toMatch(/Mondlampe|Sonnenlampe|Leihwerk/);
});

/** Sends the request and waits until whoever decides has been told, which happens afterwards. */
async function askForAccess(place: Id): Promise<Id> {
  await reader.request('POST', '/api/access-requests', { body: { board: place } });
  await vi.waitUntil(async () => {
    const told = await own.database
      .selectFrom('notification')
      .select('id')
      .where('board_id', '=', place)
      .where('kind', '=', 'access_requested')
      .execute();
    return told.length > 0;
  });
  const path = `/api/boards/${place}/access-requests`;
  const { requests } = await owner.get(path, accessRequestsSchema);
  return requests[0]?.id ?? '';
}

it('ZUG-13 AK1, VWC-04 AK2: with access declined should say the same as about a board that does not exist', async () => {
  const [closed, nowhere] = [await owner.createBoard(), randomUUID()];
  const request = await askForAccess(closed);
  await ask('POST', `/api/access-requests/${request}/answer`, { right: null });
  await reader.request('POST', '/api/access-requests', { body: { board: nowhere } });

  const { data, words } = await fileOf(reader);

  const asked = requestsSchema.parse(data['accessRequests']);
  expect(asked.map((entry) => without(entry, 'askedAt'))).toEqual([
    { askedFor: closed },
    { askedFor: nowhere },
  ]);
  // Nothing else in the file may know one of them either.
  expect([closed, nowhere].map((id) => words.split(id).length - 1)).toEqual([1, 1]);
});

it('VWC-04 AK2: with a board deleted for good should still give the request for it', async () => {
  const gone = await owner.createBoard();
  await askForAccess(gone);
  await own.database.deleteFrom('board').where('id', '=', gone).execute();

  const { data } = await fileOf(reader);

  const asked = requestsSchema.parse(data['accessRequests']);
  expect(asked.map(({ askedFor }) => askedFor)).toContain(gone);
});

it('VWC-04 AK2: with somebody who has left the team should only count the notes on its boards', async () => {
  const team = await createTeam();
  const member = `/api/teams/${team}/members/${accountOf('aylin')}`;
  await ask('PUT', member, { role: 'member' });
  const place = { type: 'team', team, project: null };
  const left = await ask('POST', '/api/boards', { name: 'Seilbahn', language: 'en', place });
  await write(left, randomUUID(), 'Gondelfarbe');
  const before = await fileOf(reader);
  await ask('DELETE', member);

  const after = await fileOf(reader);

  expect(notesOn(before, left)).toMatchObject([{ text: 'Gondelfarbe' }]);
  expect(notesOn(after, left)).toEqual([{ board: left, notes: 1 }]);
  expect(after.words).not.toMatch(/Gondelfarbe|Seilbahn/);
});

it('VWC-04 AK2: with nothing but a link to the board should still give the texts', async () => {
  const linked = await owner.createBoard();
  const { token } = await createLink(owner, linked);
  await acceptLink(reader, token);
  await write(linked, randomUUID(), 'Seen through a link');

  const file = await fileOf(reader);

  expect(notesOn(file, linked)).toMatchObject([{ text: 'Seen through a link' }]);
});

it('VWC-04 AK2: with an own board in the trash should still give its name and the texts', async () => {
  const thrown = await reader.createBoard('Thrown away');
  await write(thrown, randomUUID(), 'Still mine');
  await reader.request('POST', `/api/boards/${thrown}/trash`);

  const file = await fileOf(reader);

  expect(file.data['boardNames']).toContainEqual({ board: thrown, name: 'Thrown away' });
  expect(notesOn(file, thrown)).toMatchObject([{ text: 'Still mine' }]);
});

it('VWC-04 AK2: with changes newer than the snapshot should give every note once and as it is now', async () => {
  const board = await reader.createBoard();
  const [gone, added] = [randomUUID(), randomUUID()];
  await submit(board, 'aylin', newNote(gone));
  await submitOnly(board, 'aylin', newText(gone, 'Last words'));
  await submitOnly(
    board,
    'aylin',
    { op: 'delete', object: gone },
    newNote(added, { assignee: accountOf('aylin') }),
    newText(added, 'Just written'),
  );

  const { data } = await fileOf(reader);

  const written = notesSchema.parse(data['writtenNotes']).filter((note) => note.board === board);
  const assigned = objectsSchema.parse(data['assignments']).filter((each) => each.board === board);
  expect(written).toHaveLength(2);
  expect(written).toEqual(
    expect.arrayContaining([
      { board, id: gone, isDeleted: true, text: 'Last words' },
      { board, id: added, isDeleted: false, text: 'Just written' },
    ]),
  );
  expect(assigned).toEqual([
    { board, id: added, kind: 'note', isRemoved: false, isDeleted: false },
  ]);
});

it('VWC-04 AK2: with a person among several in charge should give the objects, deleted ones as well, and say where they were taken off', async () => {
  const board = await reader.createBoard();
  const [kept, gone, given] = [randomUUID(), randomUUID(), randomUUID()];
  const entry = `assignees/${accountOf('aylin')}`;
  const inCharge: Record<`assignees/${string}`, Ranked> = { [entry]: { rank: 'V00000' } };
  await submit(
    board,
    'aylin',
    newNote(kept, inCharge),
    newNote(gone, inCharge),
    newNote(given, inCharge),
  );

  await submit(
    board,
    'aylin',
    { op: 'delete', object: gone },
    { op: 'set', object: given, props: { [entry]: null } },
  );
  await submitOnly(board, 'aylin', { op: 'set', object: kept, props: { x: 8 } });

  const { data } = await fileOf(reader);
  const assigned = objectsSchema.parse(data['assignments']).filter((each) => each.board === board);
  expect(assigned).toHaveLength(3);
  expect(assigned).toEqual(
    expect.arrayContaining([
      { board, id: kept, kind: 'note', isRemoved: false, isDeleted: false },
      { board, id: gone, kind: 'note', isRemoved: false, isDeleted: true },
      { board, id: given, kind: 'note', isRemoved: true, isDeleted: false },
    ]),
  );
});
