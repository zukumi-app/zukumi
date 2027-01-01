import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { kinds, type Id, type NewObject } from '@zukumi/model';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { Documents } from '../src/document/documents.ts';
import { BoardFiles } from '../src/keeper/board-files.ts';
import type { Erased } from '../src/keeper/for-each.ts';
import {
  eraseLeftFiles,
  eraseUnusedPictures,
  noteUnusedPictures,
} from '../src/keeper/unused-pictures.ts';
import type { Client } from './support/client.ts';
import { asKeeper } from './support/keeper.ts';
import { pictures } from './support/pictures.ts';
import { startServer, type TestServer } from './support/server.ts';

const dayMs = 24 * 60 * 60_000;
export let server: TestServer;
export let aylin: Client;
export let keeper: Database;
export let files: BoardFiles;
export let board: Id;

/** What follows happens on the new board. */
export async function goToNewBoard(name: string): Promise<void> {
  board = await aylin.createBoard(name);
}

export const daysFromNow = (days: number): Date => new Date(Date.now() + days * dayMs);

export async function upload(
  picture: Id = randomUUID(),
  type: 'png' | 'jpeg' = 'png',
): Promise<Id> {
  const path = new URL(`/api/boards/${board}/media/${picture}`, server.url);
  const { status } = await fetch(path, {
    method: 'PUT',
    headers: { cookie: aylin.cookie, origin: server.url, 'content-type': `image/${type}` },
    body: new Uint8Array(pictures[type]),
  });
  expect(status).toBe(201);
  return picture;
}

export function imageOf(picture: Id): NewObject {
  const props = { ...kinds.image.defaults(), x: 0, y: 0, order: 'V00000', media: picture };
  return { id: randomUUID(), kind: 'image', props, texts: {} };
}

/** Shows the picture on the board and returns the object. */
export async function show(picture: Id): Promise<Id> {
  const object = imageOf(picture);
  await server.app
    .get(Documents)
    .change(board, () => Promise.resolve({ operations: [{ op: 'put', object }], result: null }));
  return object.id;
}

export async function takeAway(object: Id): Promise<void> {
  await server.app
    .get(Documents)
    .change(board, () => Promise.resolve({ operations: [{ op: 'delete', object }], result: null }));
}

export async function rowOf(picture: Id): Promise<{ unused: boolean } | null> {
  const row = await server.database
    .selectFrom('media')
    .select('unused_since')
    .where('id', '=', picture)
    .executeTakeFirst();
  return row === undefined ? null : { unused: row.unused_since !== null };
}

export async function fileOf(picture: Id): Promise<string> {
  const { board_id: owner, sha256 } = await server.database
    .selectFrom('media')
    .select(['board_id', 'sha256'])
    .where('id', '=', picture)
    .executeTakeFirstOrThrow();
  return join(server.mediaDirectory, owner, sha256.toString('hex'));
}

/** As if it were later. The pictures get older instead, because the database has a clock of its own. */
export async function eraseUnusedAt(then: Date): Promise<Erased> {
  const now = new Date();
  await sql`
    update media set unused_since = unused_since - (${then}::timestamptz - ${now}::timestamptz)
  `.execute(server.database);
  return eraseUnusedPictures(keeper, now);
}

/** Deletes what is due, as the daily run does after it has taken note. */
export async function erase(now: Date): Promise<number> {
  const unused = await eraseUnusedAt(now);
  const left = await eraseLeftFiles(keeper, files, now);
  expect([...unused.failures, ...left.failures]).toEqual([]);
  return unused.count;
}

/** Notes unused pictures now and deletes them after the days. */
export async function pass(days: number): Promise<number> {
  await noteUnusedPictures(keeper, new Date());
  return erase(daysFromNow(days));
}

/** Has to be called at the top of every file with tests. */
export function prepareTests(): void {
  beforeEach(async () => {
    server = await startServer();
    aylin = await server.signIn('aylin');
    keeper = connect(asKeeper(server.databaseUrl));
    files = new BoardFiles(server.mediaDirectory);
    board = await aylin.createBoard('Plans');
  });

  afterEach(async () => {
    await keeper.destroy();
    await server.close();
  });
}
