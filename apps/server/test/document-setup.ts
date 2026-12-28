import { randomUUID } from 'node:crypto';
import type { BoardDocument, BoardObject, Id, Transaction, TransactionResult } from '@zukumi/model';
import { afterAll, beforeAll } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { accountOf, startServer, type Person, type TestServer } from './support/server.ts';

export let server: TestServer;
export let other: TestServer;
export let aylin: Client;

export async function write(
  board: Id,
  transactions: Transaction[],
  { person = 'aylin', instance = server }: { person?: Person; instance?: TestServer } = {},
): Promise<TransactionResult[]> {
  const { copy } = await instance.app.get(Documents).follow(board, () => undefined);
  return copy.submit(accountOf(person), transactions);
}

export function read(board: Id, instance = server): Promise<BoardDocument> {
  return instance.app.get(Documents).open(board);
}

export function find(document: BoardDocument, id: Id): BoardObject | undefined {
  return document.objects.find((object) => object.id === id);
}

export async function boardWithNote(): Promise<{ board: Id; note: Id }> {
  const board = await aylin.createBoard();
  const note = randomUUID();
  await write(board, [transaction(newNote(note))]);
  return { board, note };
}

/** Has to be called at the top of every file with tests. */
export function prepareTests(): void {
  beforeAll(async () => {
    server = await startServer();
    other = await startServer({ databaseUrl: server.databaseUrl });
    aylin = await server.signIn('aylin');
  });

  afterAll(async () => {
    await Promise.all([server.close(), other.close()]);
  });
}
