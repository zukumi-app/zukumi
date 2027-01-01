import { randomUUID } from 'node:crypto';
import {
  boardDocumentSchema,
  kinds,
  type Id,
  type Operation,
  type SentTransaction,
} from '@zukumi/model';
import {
  boardDetailsSchema,
  insertedTemplateSchema,
  objectInfoSchema,
  ownTemplateSchema,
  readingMs,
  type BoardPatch,
  type ObjectInfo,
  type RoundSettings,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { vi } from 'vitest';
import { Documents } from '../../src/document/documents.ts';
import type { Mark } from '../../src/object-info/marks.ts';
import { newNote, transaction } from './changes.ts';
import type { Client } from './client.ts';
import { LiveConnection } from './live.ts';
import { hiddenNote, save, startRound } from './rounds.ts';
import { accountOf, startServer, type Person, type TestServer } from './server.ts';

export const minute = 60_000;

export let server: TestServer;

/** Owns every board. */
export let aylin: Client;

/** May edit. */
export let jonas: Client;

export let board: Id;

let version: number;

/** Without anything set up on it. */
export async function openNewBoard(): Promise<void> {
  board = await aylin.createBoard();
}

export async function setTo(patch: BoardPatch): Promise<void> {
  const { status } = await aylin.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': `"${String(version)}"` },
    body: patch,
  });
  if (status !== 200) throw new Error(`The setting was refused with ${String(status)}`);
  version += 1;
}

async function submit(account: Id, made: SentTransaction): Promise<void> {
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  const results = await copy.submit(account, [made]);
  leave();
  if (results.some(({ status }) => status !== 'accepted')) throw new Error('Not accepted');
}

export const changeAs = (account: Id, ...operations: Operation[]): Promise<void> =>
  submit(account, transaction(...operations));

/** Made during the round, but sent only after it. */
export const changeLate = (
  person: Person,
  unnamedBy: Id,
  ...operations: Operation[]
): Promise<void> => submit(accountOf(person), { ...transaction(...operations), unnamedBy });

export const change = (person: Person, ...operations: Operation[]): Promise<void> =>
  changeAs(accountOf(person), ...operations);

export const move = (object: Id, x = 50): Operation => ({ op: 'set', object, props: { x } });

export function newCard(object: Id): Operation {
  const props = { ...kinds.card.defaults(), x: 400, y: 0, order: 'V00001' };
  return { op: 'create', object, kind: 'card', props };
}

export const pathTo = (object: Id): string => `/api/boards/${board}/objects/${object}/info`;

export const infoOf = (object: Id, client = aylin): Promise<ObjectInfo> =>
  client.get(pathTo(object), objectInfoSchema);

/** Everything that is stored, as somebody with access to the database would see it. */
export async function storedRows(): Promise<unknown[]> {
  const { rows } = await sql`
    select object_id, created_by, created_at, changed_by, changed_at, is_sealed
    from object_info where board_id = ${board}
  `.execute(server.database);
  return rows;
}

export const nothing: ObjectInfo = { isFromTemplate: false, created: null, changed: null };

export const sealed = (object: Id): object => ({
  ...{ object_id: object, is_sealed: true },
  ...{ created_by: null, created_at: null, changed_by: null, changed_at: null },
});

/** A round whose notes have just been shown, so Incognito is still on. */
export async function shownRound(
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

/** Everybody has read what the round has brought. */
export function endIncognito(): void {
  server.advanceTime(readingMs);
}

/** Written by Jonas in a round that does not name anybody. Incognito is over. */
export async function noteOfRound(names: 'anonymous' | 'withheld'): Promise<Id> {
  const isAnonymous = names === 'anonymous';
  await shownRound(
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
  endIncognito();
  const { objects } = await aylin.get(`/api/boards/${board}/document`, boardDocumentSchema);
  const [note, ...more] = objects.filter(({ kind }) => kind === 'note').map(({ id }) => id);
  if (note === undefined || more.length > 0) throw new Error('There is not exactly one note');
  return note;
}

const newKey = () => ({ 'idempotency-key': randomUUID() });

export async function copyBoard(): Promise<Id> {
  const { body } = await aylin.request('POST', `/api/boards/${board}/copies`, {
    headers: newKey(),
    body: { name: 'Copy', withVoteResults: false },
  });
  return boardDetailsSchema.parse(body).id;
}

/** From here on everything happens on the copy. */
export async function openCopy(): Promise<void> {
  board = await copyBoard();
  version = 1;
}

export async function saveTemplate(): Promise<Id> {
  const { body } = await aylin.request('POST', '/api/own-templates', {
    headers: newKey(),
    body: { board, frame: null, name: 'Start', audience: { type: 'personal' } },
  });
  return ownTemplateSchema.parse(body).id;
}

export async function insertInto(target: Id, template: Id): Promise<Id[]> {
  const { body } = await aylin.request('POST', `/api/boards/${target}/own-templates/${template}`, {
    headers: newKey(),
  });
  return insertedTemplateSchema.parse(body).objects;
}

export async function startFromTemplate(): Promise<Id> {
  const started = await aylin.createBoard();
  await insertInto(started, await saveTemplate());
  return started;
}

/** Saves the board as a template and begins another one with it. Turned on only afterwards. */
export async function onlyNoteFromTemplate(): Promise<Id> {
  const template = await saveTemplate();
  board = await aylin.createBoard();
  version = 1;
  await aylin.share(board, accountOf('jonas'), 'edit');
  const [note] = await insertInto(board, template);
  if (note === undefined) throw new Error('The template is empty');
  await setTo({ recordsChanges: true });
  return note;
}

export async function noteFromTemplate(): Promise<Id> {
  await change('jonas', newNote(randomUUID()));
  return onlyNoteFromTemplate();
}

export const changedBy = (person: Person): Mark => ({
  ...{ created: null, changed: accountOf(person), isForgotten: false, isSealed: false },
});

export async function setUp(): Promise<void> {
  server = await startServer();
}

export async function prepare(): Promise<void> {
  // Every person may only ask a few times within a minute.
  server.advanceTime(minute);
  [aylin, jonas] = await Promise.all([server.signIn('aylin'), server.signIn('jonas')]);
  board = await aylin.createBoard();
  version = 1;
  await aylin.share(board, accountOf('jonas'), 'edit');
  await setTo({ recordsChanges: true });
}

export async function tearDown(): Promise<void> {
  await server.close();
}
