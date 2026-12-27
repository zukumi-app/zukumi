import { randomUUID } from 'node:crypto';
import {
  boardDetailsSchema,
  boardDocumentSchema,
  boardVersionSchema,
  insertedTemplateSchema,
  kinds,
  meSchema,
  objectInfoSchema,
  ownTemplateSchema,
  type BoardPatch,
  type Id,
  type ObjectInfo,
  type Operation,
  type RoundSettings,
} from '@zukumi/model';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import type { Mark } from '../src/object-info/marks.ts';
import { recordMarks } from '../src/object-info/record-marks.ts';
import { newNote, newText, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { codeOf, createLink, joinedGuest } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { hiddenNote, save, startRound } from './support/rounds.ts';
import { accountOf, startServer, type Person, type TestServer } from './support/server.ts';

const minute = 60_000;
let server: TestServer;
/** Owns every board. */
let aylin: Client;
/** May edit. */
let jonas: Client;
let board: Id;
let version: number;

beforeAll(async () => {
  server = await startServer();
});

beforeEach(async () => {
  // Every person may only ask a few times within a minute.
  server.advanceTime(minute);
  [aylin, jonas] = await Promise.all([server.signIn('aylin'), server.signIn('jonas')]);
  board = await aylin.createBoard();
  version = 1;
  await aylin.share(board, accountOf('jonas'), 'edit');
  await setTo({ recordsChanges: true });
});

afterAll(async () => {
  await server.close();
});

async function setTo(patch: BoardPatch): Promise<void> {
  const { status } = await aylin.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': `"${String(version)}"` },
    body: patch,
  });
  if (status !== 200) throw new Error(`The setting was refused with ${String(status)}`);
  version += 1;
}

async function changeAs(account: Id, ...operations: Operation[]): Promise<void> {
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  const results = await copy.submit(account, [transaction(...operations)]);
  leave();
  if (results.some(({ status }) => status !== 'accepted')) throw new Error('Not accepted');
}
const change = (person: Person, ...operations: Operation[]) =>
  changeAs(accountOf(person), ...operations);

const move = (object: Id, x = 50): Operation => ({ op: 'set', object, props: { x } });
function newCard(object: Id): Operation {
  const props = { ...kinds.card.defaults(), x: 400, y: 0, order: 'V00001' };
  return { op: 'create', object, kind: 'card', props };
}

const pathTo = (object: Id) => `/api/boards/${board}/objects/${object}/info`;
const infoOf = (object: Id, client = aylin): Promise<ObjectInfo> =>
  client.get(pathTo(object), objectInfoSchema);

/** Everything that is stored, as somebody with access to the database would see it. */
async function storedRows(): Promise<unknown[]> {
  const { rows } = await sql`
    select object_id, created_by, created_at, changed_by, changed_at, is_sealed
    from object_info where board_id = ${board}
  `.execute(server.database);
  return rows;
}

const nothing: ObjectInfo = { isFromTemplate: false, created: null, changed: null };
const sealed = (object: Id) => ({
  ...{ object_id: object, is_sealed: true },
  ...{ created_by: null, created_at: null, changed_by: null, changed_at: null },
});

/** A round whose notes are shown. Incognito lasts until somebody turns it off. */
async function shownRound(
  settings: Partial<RoundSettings> = {},
  write: (round: Id) => Promise<void> = () => Promise.resolve(),
): Promise<Id> {
  const { id } = await startRound(aylin, board, settings);
  server.advanceTime(5_000);
  await write(id);
  await aylin.request('POST', `/api/boards/${board}/rounds/${id}/reveal`);
  server.advanceTime(6_000);
  await vi.waitUntil(
    async () => {
      const { rows } = await sql`
        select from round where id = ${id} and shown_at is not null
      `.execute(server.database);
      return rows.length === 1;
    },
    { timeout: 10_000, interval: 20 },
  );
  server.advanceTime(1_000);
  return id;
}

async function turnOffIncognito(round: Id): Promise<void> {
  const { status } = await aylin.request('POST', `/api/boards/${board}/rounds/${round}/off`);
  if (status >= 300) throw new Error(`Turning it off failed with ${String(status)}`);
}

it('OBJ-15 AK1: with an object created by one person and changed by another should name both with the time', async () => {
  const card = randomUUID();
  await change('aylin', newCard(card));
  server.advanceTime(5 * minute);
  await change('jonas', move(card));

  const { created, changed } = await infoOf(card, jonas);

  expect(created).toMatchObject({ by: { id: accountOf('aylin') }, isGuest: false });
  expect(changed).toMatchObject({ by: { id: accountOf('jonas') }, isGuest: false });
  expect(Date.parse(changed?.at ?? '') - Date.parse(created?.at ?? '')).toBeGreaterThanOrEqual(
    5 * minute,
  );
  // Nothing more exact than the minute is stored.
  expect([created?.at, changed?.at].map((at) => at?.slice(-8))).toEqual([':00.000Z', ':00.000Z']);
});

it('OBJ-15 AK2: with only another place among the layers should count as no change', async () => {
  const card = randomUUID();
  await change('aylin', newCard(card));

  await change('jonas', { op: 'set', object: card, props: { order: 'V00009' } });

  expect((await infoOf(card)).changed).toBeNull();
});

it('OBJ-15 AK2: with an object deleted and brought back should keep who has created it', async () => {
  const card = randomUUID();
  await change('aylin', newCard(card));
  await change('jonas', { op: 'delete', object: card });

  await change('jonas', { op: 'restore', object: card });

  expect(await infoOf(card)).toMatchObject({
    created: { by: { id: accountOf('aylin') } },
    changed: { by: { id: accountOf('jonas') } },
  });
});

it('OBJ-15 AK2: with an object from before the setting brought back should not claim that somebody created it then', async () => {
  await setTo({ recordsChanges: false });
  const card = randomUUID();
  await change('aylin', newCard(card));
  await setTo({ recordsChanges: true });
  await change('aylin', { op: 'delete', object: card });

  await change('jonas', { op: 'restore', object: card });

  expect(await infoOf(card)).toMatchObject({
    created: null,
    changed: { by: { id: accountOf('jonas') } },
  });
});

it('BRD-09 AK4: with a new board should store nothing about people', async () => {
  board = await aylin.createBoard();
  const card = randomUUID();
  await change('aylin', newCard(card), move(card));

  const answer = await aylin.request('GET', pathTo(card));

  expect(await storedRows()).toEqual([]);
  expect([answer.status, codeOf(answer)]).toEqual([404, 'not_found']);
});

it('BRD-09 AK4: with the setting turned off should delete everything at once, also for when it is turned on again', async () => {
  const card = randomUUID();
  await change('aylin', newCard(card));

  await setTo({ recordsChanges: false });

  expect(await storedRows()).toEqual([]);
  await setTo({ recordsChanges: true });
  expect(await infoOf(card)).toEqual(nothing);
});

it('OBJ-15 AK4: with a guest without an account changing something should tell the others only that it was a guest', async () => {
  const { token } = await createLink(aylin, board, 'edit');
  const guest = await joinedGuest(server.url, token);
  const { person } = await guest.get('/api/me', meSchema);
  const card = randomUUID();
  await change('aylin', newCard(card));

  await changeAs(person.id, move(card));

  expect((await infoOf(card)).changed).toMatchObject({ by: null, isGuest: true });
  expect(JSON.stringify(await storedRows())).not.toContain(person.id);
});

it('OBJ-15 AK4: with a guest of the organization should store no person and tell the guest nothing', async () => {
  await aylin.share(board, accountOf('lotte'), 'edit');
  const lotte = await server.signIn('lotte');
  const card = randomUUID();
  await change('lotte', newCard(card));

  const answer = await lotte.request('GET', pathTo(card));

  expect([answer.status, codeOf(answer)]).toEqual([403, 'forbidden']);
  expect(await infoOf(card)).toMatchObject({ created: { by: null, isGuest: true } });
  expect(JSON.stringify(await storedRows())).not.toContain(accountOf('lotte'));
});

it('OBJ-15 AK3: with Incognito should tell nothing and store nobody', async () => {
  const [before, during] = [randomUUID(), randomUUID()];
  await change('aylin', newCard(before));
  await change('jonas', move(before));
  const round = await shownRound();

  await change('jonas', move(before, 70), newCard(during));

  const answer = await aylin.request('GET', pathTo(before));
  expect(codeOf(answer)).toBe('round_running');
  const rows = await storedRows();
  expect(rows).toContainEqual(sealed(during));
  expect(rows).toContainEqual(
    expect.objectContaining({ object_id: before, changed_by: null, changed_at: null }),
  );
  await turnOffIncognito(round);
  expect(await infoOf(before)).toMatchObject({
    created: { by: { id: accountOf('aylin') } },
    changed: null,
  });
});

it('OBJ-15 AK3: with things from Incognito changed by whoever made them should never name that person', async () => {
  const [note, converted, card] = [randomUUID(), randomUUID(), randomUUID()];
  const round = await shownRound();
  await change('jonas', newNote(note), newNote(converted), newCard(card));
  await turnOffIncognito(round);

  await change('jonas', { op: 'convert', object: converted, kind: 'card' });
  await change('jonas', move(note), move(converted), move(card));

  for (const object of [note, converted, card]) {
    expect(await infoOf(object)).toEqual(nothing);
  }
  expect(JSON.stringify(await storedRows())).not.toContain(accountOf('jonas'));
});

/** Written by Jonas in a round that does not name anybody. Incognito is over. */
async function noteOfRound(names: 'anonymous' | 'withheld'): Promise<Id> {
  const isAnonymous = names === 'anonymous';
  const round = await shownRound(
    {
      names,
      others: isAnonymous ? 'count' : 'sheets',
      look: isAnonymous ? { format: 'normal', scale: 1, color: 'straw' } : null,
    },
    async (id) => {
      const writing = await LiveConnection.join(jonas, board);
      const { status } = await save(writing, hiddenNote(id));
      writing.socket.terminate();
      await writing.closed;
      if (status !== 'saved') throw new Error('The hidden note was refused');
    },
  );
  await turnOffIncognito(round);
  const { objects } = await aylin.get(`/api/boards/${board}/document`, boardDocumentSchema);
  const [note, ...more] = objects.filter(({ kind }) => kind === 'note').map(({ id }) => id);
  if (note === undefined || more.length > 0) throw new Error('There is not exactly one note');
  return note;
}

it.each(['anonymous', 'withheld'] as const)(
  'OBJ-15 AK3: with the names of a round %s should never name whoever wrote a note and changes it later',
  async (names) => {
    const note = await noteOfRound(names);

    await change('jonas', move(note), { op: 'convert', object: note, kind: 'card' }, move(note, 9));

    expect(await storedRows()).toEqual([sealed(note)]);
    expect(await infoOf(note)).toEqual(nothing);
  },
);

it('OBJ-15 AK3: with the setting turned on after Incognito should not name anybody for what came from it', async () => {
  await setTo({ recordsChanges: false });
  const card = randomUUID();
  const round = await shownRound();
  await change('jonas', newCard(card));
  await turnOffIncognito(round);

  await setTo({ recordsChanges: true });
  await change('jonas', move(card));

  expect(await storedRows()).toEqual([sealed(card)]);
});

it('OBJ-15 AK3: with the names on notes turned off should not name anybody for a note, but for a card', async () => {
  const [note, card] = [randomUUID(), randomUUID()];
  await change('jonas', newNote(note), newCard(card));

  await setTo({ authorDisplay: 'never' });

  expect((await infoOf(note)).created).toMatchObject({ by: null, isGuest: false });
  expect((await infoOf(card)).created).toMatchObject({ by: { id: accountOf('jonas') } });
});

it('OBJ-15 AK2: with an ordinary object converted by somebody else should count as a change', async () => {
  const card = randomUUID();
  await change('aylin', newCard(card));

  await change('jonas', { op: 'convert', object: card, kind: 'shape' });

  expect(await infoOf(card)).toMatchObject({
    created: { by: { id: accountOf('aylin') } },
    changed: { by: { id: accountOf('jonas') } },
  });
});

const newKey = () => ({ 'idempotency-key': randomUUID() });

async function copyBoard(): Promise<Id> {
  const { body } = await aylin.request('POST', `/api/boards/${board}/copies`, {
    headers: newKey(),
    body: { name: 'Copy', withVoteResults: false },
  });
  return boardDetailsSchema.parse(body).id;
}

async function saveTemplate(): Promise<Id> {
  const { body } = await aylin.request('POST', '/api/own-templates', {
    headers: newKey(),
    body: { board, frame: null, name: 'Start', audience: { type: 'personal' } },
  });
  return ownTemplateSchema.parse(body).id;
}

async function insertInto(target: Id, template: Id): Promise<Id[]> {
  const { body } = await aylin.request('POST', `/api/boards/${target}/own-templates/${template}`, {
    headers: newKey(),
  });
  return insertedTemplateSchema.parse(body).objects;
}

async function startFromTemplate(): Promise<Id> {
  const started = await aylin.createBoard();
  await insertInto(started, await saveTemplate());
  return started;
}

it.each([
  ['a copy of it', copyBoard],
  ['a board begun with a template from it', startFromTemplate],
])(
  'BRD-09 AK4, OBJ-15 AK6: with it turned on should have it turned off and nobody named on %s',
  async (_, make) => {
    await change('jonas', newCard(randomUUID()));

    const made = await make();

    const { recordsChanges } = await aylin.get(`/api/boards/${made}`, boardDetailsSchema);
    const { objects } = await aylin.get(`/api/boards/${made}/document`, boardDocumentSchema);
    const { rows } = await sql`
      select from object_info
      where board_id = ${made} and (created_at is not null or changed_at is not null)
    `.execute(server.database);
    expect(recordsChanges).toBe(false);
    expect(objects).toHaveLength(1);
    expect(JSON.stringify(objects)).not.toContain(accountOf('jonas'));
    expect(rows).toEqual([]);
  },
);

/** Saves the board as a template and begins another one with it. Turned on only afterwards. */
async function onlyNoteFromTemplate(): Promise<Id> {
  const template = await saveTemplate();
  board = await aylin.createBoard();
  version = 1;
  await aylin.share(board, accountOf('jonas'), 'edit');
  const [note] = await insertInto(board, template);
  if (note === undefined) throw new Error('The template is empty');
  await setTo({ recordsChanges: true });
  return note;
}

async function noteFromTemplate(): Promise<Id> {
  await change('jonas', newNote(randomUUID()));
  return onlyNoteFromTemplate();
}

it.each(['anonymous', 'withheld'] as const)(
  'OBJ-15 AK3: with a template from a board with a round %s should never name whoever wrote a note and changes it there, also in a template of that',
  async (names) => {
    await noteOfRound(names);
    const first = await onlyNoteFromTemplate();
    await change('jonas', move(first));
    const inFirst = [await infoOf(first), await storedRows()];

    const second = await onlyNoteFromTemplate();
    await change('jonas', move(second));

    expect(inFirst).toEqual([nothing, [sealed(first)]]);
    expect([await infoOf(second), await storedRows()]).toEqual([nothing, [sealed(second)]]);
  },
);

it('OBJ-15 AK3: with a template from before anybody kept whether a note in it is anonymous should not name anybody', async () => {
  await change('jonas', newNote(randomUUID()));
  const template = await saveTemplate();
  await sql`update template set has_anonymous = default where id = ${template}`.execute(
    server.database,
  );
  const [note = ''] = await insertInto(board, template);

  await change('jonas', move(note));

  expect(await infoOf(note)).toEqual(nothing);
});

it('OBJ-15 AK3: with a copy of a board with a note from a template should not name anybody for it, also not whoever changes it', async () => {
  await noteFromTemplate();
  board = await copyBoard();
  version = 1;
  await aylin.share(board, accountOf('jonas'), 'edit');
  await setTo({ recordsChanges: true });
  const { objects } = await aylin.get(`/api/boards/${board}/document`, boardDocumentSchema);
  const [{ id: note } = { id: '' }] = objects;

  await change('jonas', move(note));

  expect(await infoOf(note)).toEqual(nothing);
});

it('OBJ-15 AK1: with a template made from a board begun with a template should still say where the note comes from', async () => {
  await noteFromTemplate();

  const note = await onlyNoteFromTemplate();

  expect(await infoOf(note)).toEqual({ ...nothing, isFromTemplate: true });
});

it('OBJ-15 AK1: with a note from a template should say so, and then who has changed it', async () => {
  const note = await noteFromTemplate();
  const before = await infoOf(note);

  await change('jonas', move(note));

  expect(before).toEqual({ ...nothing, isFromTemplate: true });
  expect(await infoOf(note)).toMatchObject({
    isFromTemplate: true,
    created: null,
    changed: { by: { id: accountOf('jonas') } },
  });
});

it('BRD-09 AK4: with the setting turned off and on again should forget who has changed a note from a template, but not where it comes from', async () => {
  const note = await noteFromTemplate();
  await change('jonas', move(note));

  await setTo({ recordsChanges: false });

  expect(JSON.stringify(await storedRows())).not.toContain(accountOf('jonas'));
  await setTo({ recordsChanges: true });
  expect(await infoOf(note)).toEqual({ ...nothing, isFromTemplate: true });
});

it('OBJ-15 AK3: with a template used during Incognito should never name anybody for its notes', async () => {
  await change('aylin', newNote(randomUUID()));
  const template = await saveTemplate();
  const round = await shownRound();
  const [note = ''] = await insertInto(board, template);
  await turnOffIncognito(round);

  await change('jonas', move(note));

  expect(await infoOf(note)).toEqual(nothing);
  expect(await storedRows()).toContainEqual(sealed(note));
});

it('OBJ-15 AK6: with an object of somebody else should name nobody in the document an export is made of, in a version, a template and the search', async () => {
  const card = randomUUID();
  await change('jonas', newCard(card), newText(card, 'Quittengelee'));
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  await copy.saveSnapshot();
  leave();
  const { body } = await aylin.request('POST', `/api/boards/${board}/versions`, {
    body: { name: 'Now' },
  });
  const version = boardVersionSchema.parse(body).id;
  const template = await saveTemplate();

  const answers = await Promise.all(
    [
      `/api/boards/${board}/document`,
      `/api/boards/${board}/versions/${version}`,
      '/api/search?text=Quittengelee',
    ].map((path) => aylin.request('GET', path)),
  );

  const { rows } = await sql`select objects from template where id = ${template}`.execute(
    server.database,
  );
  const contents = [...answers.map((answer) => answer.body), rows].map((it) => JSON.stringify(it));
  // Otherwise nothing would be proven.
  expect(contents.map((content) => content.includes('Quittengelee'))).toEqual([
    ...[true, true, true, true],
  ]);
  expect(contents.filter((content) => content.includes(accountOf('jonas')))).toEqual([]);
});

it('OBJ-15 AK1: with an object that does not exist should say so', async () => {
  const answer = await aylin.request('GET', pathTo(randomUUID()));

  expect([answer.status, codeOf(answer)]).toEqual([404, 'not_found']);
});

it('OBJ-15 AK6: with somebody going through many objects should stop after twenty within a minute', async () => {
  const card = randomUUID();
  await change('aylin', newCard(card));
  for (let count = 0; count < 20; count += 1) await infoOf(card);

  const answer = await aylin.request('GET', pathTo(card));

  expect([answer.status, codeOf(answer)]).toEqual([429, 'rate_limited']);
});

const changedBy = (person: Person): Mark => ({
  ...{ created: null, changed: accountOf(person), isForgotten: false, isSealed: false },
});

it('OBJ-15 AK2: with the same person changing it again within a minute should not write again', async () => {
  const card = randomUUID();
  const marks = new Map([[card, changedBy('jonas')]]);
  const writes = () =>
    sql`select xmin::text from object_info where object_id = ${card}`.execute(server.database);
  await recordMarks(server.database, board, marks, new Date('2026-12-01T10:00:01.000Z'));
  const { rows: before } = await writes();

  await recordMarks(server.database, board, marks, new Date('2026-12-01T10:00:59.000Z'));

  expect(before).toHaveLength(1);
  expect((await writes()).rows).toEqual(before);
});

it('OBJ-15 AK2: with very many objects moved at once should keep all of them', async () => {
  const marks = new Map(Array.from({ length: 10_000 }, () => [randomUUID(), changedBy('jonas')]));

  await recordMarks(server.database, board, marks, new Date('2026-12-01T10:00:00.000Z'));

  expect(await storedRows()).toHaveLength(10_000);
});
