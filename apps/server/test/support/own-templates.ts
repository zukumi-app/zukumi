import { randomUUID } from 'node:crypto';
import { access, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  boardDocumentSchema,
  emptyTextField,
  kinds,
  plainText,
  type BoardObject,
  type Id,
  type NewObject,
  type NoteProps,
} from '@zukumi/model';
import {
  ownTemplatePageSchema,
  ownTemplateSchema,
  type OwnTemplate,
  type TemplateAudience,
} from '@zukumi/model/service';
import { newTextField } from '@zukumi/model/text';
import { expect } from 'vitest';
import { connect } from '../../src/database/database.ts';
import { Documents } from '../../src/document/documents.ts';
import { BoardFiles } from '../../src/keeper/board-files.ts';
import { executeNextOrder } from '../../src/keeper/execute-orders.ts';
import { mebibyte } from '../../src/media/storage-usage.ts';
import { richText, textOf } from './changes.ts';
import { idIn, type Answer, type Client } from './client.ts';
import { asKeeper } from './keeper.ts';
import { pictures } from './pictures.ts';
import { accountOf, startServer, type Person, type TestServer } from './server.ts';

const personal: TemplateAudience = { type: 'personal' };

export let server: TestServer;

/** Owns the boards. */
export let aylin: Client;

/** A member like Aylin. */
export let emil: Client;

/** Owns the organization. */
export let mira: Client;

/** Guest of the organization. */
export let lotte: Client;

export async function put(board: Id, ...objects: NewObject[]): Promise<void> {
  await server.app.get(Documents).change(board, () =>
    Promise.resolve({
      operations: objects.map((object) => ({ op: 'put', object })),
      result: null,
    }),
  );
}

export function note(id: Id, text: string, more: Partial<NoteProps> = {}): NewObject {
  const place = { x: 0, y: 0, order: 'V00001', author: accountOf('aylin') };
  const props = { ...kinds.note.defaults(), ...place, ...more };
  return { id, kind: 'note', props, texts: { text: newTextField(id, richText(text)) } };
}

export function frame(id: Id): NewObject {
  const props = { ...kinds.frame.defaults(), x: 0, y: 0, order: 'V00000' };
  return { id, kind: 'frame', props, texts: { text: emptyTextField(id) } };
}

export async function boardWith(...texts: string[]): Promise<Id> {
  const board = await aylin.createBoard();
  await put(board, ...texts.map((text) => note(randomUUID(), text)));
  return board;
}

interface Choice {
  readonly frame?: Id;
  readonly name?: string;
  readonly audience?: TemplateAudience;
  readonly key?: Id;
}

export function save(
  client: Client,
  board: Id,
  { frame: only, name = 'Plans', audience = personal, key = randomUUID() }: Choice = {},
): Promise<Answer> {
  return client.request('POST', '/api/own-templates', {
    headers: { 'idempotency-key': key },
    body: { board, frame: only ?? null, name, audience },
  });
}

export async function saved(client: Client, board: Id, choice?: Choice): Promise<OwnTemplate> {
  return ownTemplateSchema.parse((await save(client, board, choice)).body);
}

export async function namesFor(client: Client): Promise<string[]> {
  const { items } = await client.get('/api/own-templates', ownTemplatePageSchema);
  return items.map(({ name }) => name);
}

export function insert(
  client: Client,
  board: Id,
  template: Id,
  key: Id = randomUUID(),
): Promise<Answer> {
  return client.request('POST', `/api/boards/${board}/own-templates/${template}`, {
    headers: { 'idempotency-key': key },
  });
}

export async function objectsOn(board: Id): Promise<BoardObject[]> {
  return (await aylin.get(`/api/boards/${board}/document`, boardDocumentSchema)).objects;
}

export async function textsOn(board: Id): Promise<string[]> {
  return (await objectsOn(board)).map((object) => plainText(textOf(object).content)).toSorted();
}

export async function createTeam(...members: Person[]): Promise<Id> {
  const made = await aylin.request('POST', '/api/teams', {
    body: { name: 'Club', color: 'ocean', sign: 'leaf' },
  });
  const id = idIn(made);
  for (const member of members) {
    const path = `/api/teams/${id}/members/${accountOf(member)}`;
    await aylin.request('PUT', path, { body: { role: 'member' } });
  }
  return id;
}

export async function addPicture(
  board: Id,
  [format, content]: readonly ['png' | 'jpeg', Buffer] = ['png', pictures.png],
): Promise<Id> {
  const media = randomUUID();
  await fetch(new URL(`/api/boards/${board}/media/${media}`, server.url), {
    method: 'PUT',
    headers: { cookie: aylin.cookie, origin: server.url, 'content-type': `image/${format}` },
    body: new Uint8Array(content),
  });
  const props = { ...kinds.image.defaults(), x: 0, y: 0, order: 'V00002', media };
  await put(board, { id: randomUUID(), kind: 'image', props, texts: {} });
  return media;
}

export async function hasFilesOf(place: Id): Promise<boolean> {
  return access(join(server.mediaDirectory, place)).then(
    () => true,
    () => false,
  );
}

/** Pretends that pictures take all the space the organization has, as long as the action runs. */
export async function withFullStorage<T>(board: Id, action: () => Promise<T>): Promise<T> {
  const id = randomUUID();
  const limitTo = (organization_megabytes: number) =>
    server.database.updateTable('organization').set({ organization_megabytes }).execute();
  await limitTo(1);
  await server.database
    .insertInto('media')
    .values({
      ...{ id, board_id: board, type: 'image/png', width: 1, height: 1, bytes: mebibyte },
      ...{ sha256: Buffer.alloc(32), created_at: new Date() },
    })
    .execute();
  try {
    return await action();
  } finally {
    await server.database.deleteFrom('media').where('id', '=', id).execute();
    await limitTo(20_480);
  }
}

/** Names of the files of a board, whether a picture knows them or not. */
export function filesOf(board: Id): Promise<string[]> {
  return readdir(join(server.mediaDirectory, board)).catch(() => []);
}

export async function limitObjects(board_objects: number): Promise<void> {
  await server.database.updateTable('organization').set({ board_objects }).execute();
}

/** Lets the keeper do what is due by then, and names what still has pictures. */
export async function placesAfter(hours: number): Promise<string[]> {
  const then = new Date(Date.now() + hours * 60 * 60_000);
  const files = new BoardFiles(server.mediaDirectory);
  const keeper = connect(asKeeper(server.databaseUrl));
  const failures: unknown[] = [];
  for (;;) {
    const executed = await executeNextOrder(keeper, files, then);
    if (executed === null) break;
    failures.push(executed.failure);
  }
  await keeper.destroy();
  expect(failures.filter((failure) => failure !== null)).toEqual([]);
  return files.boards();
}

interface Target {
  readonly audience: TemplateAudience;
  /** Takes away the right to give templates to these people. */
  readonly lose: () => Promise<unknown>;
}

export const targets: [string, number, () => Promise<Target>][] = [
  [
    'removed from the team',
    404,
    async (): Promise<Target> => {
      const team = await createTeam('emil');
      const path = `/api/teams/${team}/members/${accountOf('emil')}`;
      return { audience: { type: 'team', team }, lose: () => aylin.request('DELETE', path) };
    },
  ],
  [
    'no longer an administrator',
    403,
    async (): Promise<Target> => {
      const path = `/api/organization/accounts/${accountOf('emil')}`;
      await mira.request('PATCH', path, { body: { role: 'admin' } });
      const lose = () => mira.request('PATCH', path, { body: { role: 'member' } });
      return { audience: { type: 'organization' }, lose };
    },
  ],
];

export async function setUp(): Promise<void> {
  server = await startServer();
  [aylin, emil, mira, lotte] = await Promise.all([
    server.signIn('aylin'),
    server.signIn('emil'),
    server.signIn('mira'),
    server.signIn('lotte'),
  ]);
}

export function prepare(): void {
  // Otherwise all tests together would save too often within one minute.
  server.advanceTime(60_000);
}

export async function tearDown(): Promise<void> {
  await server.close();
}
