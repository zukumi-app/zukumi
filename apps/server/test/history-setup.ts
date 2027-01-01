import { randomUUID } from 'node:crypto';
import { kinds, plainText, without, type Id, type Operation } from '@zukumi/model';
import {
  boardVersionSchema,
  versionContentsSchema,
  versionPageSchema,
  type BoardVersion,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, newText, textOf, transaction } from './support/changes.ts';
import type { Answer, Client } from './support/client.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

export const minuteMs = 60_000;
export let server: TestServer;
export let other: TestServer;
export let aylin: Client;
export let jonas: Client;

export async function sharedBoard(right = 'edit'): Promise<Id> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), right);
  return board;
}

/** Changes the board like a browser and waits until it is saved. */
export async function work(board: Id, ...operations: Operation[]): Promise<void> {
  await workOn(server, board, ...operations);
}

/** The same on one of the instances. */
export async function workOn(
  { app }: TestServer,
  board: Id,
  ...operations: Operation[]
): Promise<void> {
  const { copy, leave } = await app.get(Documents).follow(board, () => undefined);
  const results = await copy.submit(accountOf('aylin'), [transaction(...operations)]);
  leave();
  if (results.some(({ status }) => status !== 'accepted')) throw new Error('Not accepted');
}

export async function write(board: Id, text: string, note: Id = randomUUID()): Promise<Id> {
  await work(board, newNote(note), newText(note, text));
  return note;
}

export async function textsOn(board: Id): Promise<string[]> {
  const { objects } = await server.app.get(Documents).open(board);
  return objects.map((object) => plainText(textOf(object).content)).toSorted();
}

export async function versionsOf(board: Id): Promise<BoardVersion[]> {
  return (await aylin.get(`/api/boards/${board}/versions`, versionPageSchema)).items;
}

/** Nobody waits for a version the server makes by itself, so it can arrive a little later. */
export async function automaticVersionsOf(board: Id): Promise<BoardVersion[]> {
  await expect.poll(async () => (await versionsOf(board)).length).toBeGreaterThan(0);
  // Waits for others that are being saved.
  await whileVersionsWait(() => Promise.resolve());
  return versionsOf(board);
}

export async function keep(board: Id, name = 'Milestone'): Promise<BoardVersion> {
  const { body } = await aylin.request('POST', `/api/boards/${board}/versions`, { body: { name } });
  return boardVersionSchema.parse(body);
}

export const restore = (
  client: Client,
  board: Id,
  version: Id,
  ifUnchangedSince?: number,
): Promise<Answer> =>
  client.request('POST', `/api/boards/${board}/versions/${version}/restore`, {
    ...(ifUnchangedSince !== undefined && { body: { ifUnchangedSince } }),
  });
export const copyOfVersion = (client: Client, board: Id, version: Id): Promise<Answer> =>
  client.request('POST', `/api/boards/${board}/copies`, {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'As it was', withVoteResults: false, version },
  });

export async function textsOf(board: Id, version: Id): Promise<string[]> {
  const path = `/api/boards/${board}/versions/${version}`;
  const { objects } = await aylin.get(path, versionContentsSchema);
  return objects.map((object) => plainText(textOf(object).content)).toSorted();
}

export function newFrame(object: Id): Operation {
  const place = { x: 9_000, y: 9_000, order: 'V00009', position: 'V00000' };
  return {
    op: 'create',
    object,
    kind: 'frame',
    props: { ...without(kinds.frame.defaults(), 'isVeiled'), ...place, width: 100, height: 100 },
  };
}

/** Waits for versions that are being saved, and keeps new ones waiting while something happens. */
export async function whileVersionsWait<T>(act: () => Promise<T>): Promise<T> {
  return server.database.transaction().execute(async (locking) => {
    await sql`lock table board_version in share mode`.execute(locking);
    return act();
  });
}

export function advance(milliseconds: number): void {
  for (const each of [server, other]) each.advanceTime(milliseconds);
}

/** Has to be called at the top of every file with tests. */
export function prepareTests(): void {
  beforeAll(async () => {
    server = await startServer();
    other = await startServer({ databaseUrl: server.databaseUrl });
    [aylin, jonas] = await Promise.all([server.signIn('aylin'), other.signIn('jonas')]);
  });

  afterAll(async () => {
    await Promise.all([server.close(), other.close()]);
  });
}
