import { randomUUID } from 'node:crypto';
import { kinds, type Id, type NewObject } from '@zukumi/model';
import { afterAll, beforeAll, expect } from 'vitest';
import { connect } from '../src/database/database.ts';
import { Documents } from '../src/document/documents.ts';
import { BoardFiles } from '../src/keeper/board-files.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
import type { Answer, Client } from './support/client.ts';
import { asKeeper } from './support/keeper.ts';
import { uploadPicture } from './support/pictures.ts';
import { startServer, type TestServer } from './support/server.ts';

export const choice = { name: 'The copy', withVoteResults: false };
export let server: TestServer;
export let aylin: Client;
export let jonas: Client;

export function copy(
  client: Client,
  board: Id,
  key: Id = randomUUID(),
  body: object = choice,
): Promise<Answer> {
  return client.request('POST', `/api/boards/${board}/copies`, {
    headers: { 'idempotency-key': key },
    body,
  });
}

export async function put(board: Id, ...objects: NewObject[]): Promise<void> {
  await server.app.get(Documents).change(board, () =>
    Promise.resolve({
      operations: objects.map((object) => ({ op: 'put', object })),
      result: null,
    }),
  );
}

export function image(id: Id, media: Id): NewObject {
  const props = { ...kinds.image.defaults(), x: 0, y: 0, order: 'V00000', media };
  return { id, kind: 'image', props, texts: {} };
}

/** A board that shows a picture. */
export async function boardWithImage(): Promise<{ board: Id; media: Id; object: Id }> {
  const board = await aylin.createBoard();
  const [media, object] = [await uploadPicture(aylin, board), randomUUID()];
  await put(board, image(object, media));
  return { board, media, object };
}

/** Lets the keeper do what is due after some minutes, and names what still has pictures. */
export async function placesAfter(minutes: number): Promise<string[]> {
  const later = new Date(Date.now() + minutes * 60_000);
  const files = new BoardFiles(server.mediaDirectory);
  const keeper = connect(asKeeper(server.databaseUrl));
  const failures: unknown[] = [];
  for (;;) {
    const executed = await executeNextOrder(keeper, files, later);
    if (executed === null) break;
    failures.push(executed.failure);
  }
  await keeper.destroy();
  expect(failures.filter((failure) => failure !== null)).toEqual([]);
  return files.boards();
}

/** Has to be called at the top of every file with tests. */
export function prepareTests(): void {
  beforeAll(async () => {
    server = await startServer();
    [aylin, jonas] = await Promise.all([server.signIn('aylin'), server.signIn('jonas')]);
  });

  afterAll(async () => {
    await server.close();
  });
}
