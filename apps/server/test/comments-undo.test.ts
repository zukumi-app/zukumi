import { randomUUID } from 'node:crypto';
import type { Id, Operation, TransactionResult } from '@zukumi/model';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { queueBehindLock } from './support/locks.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';
import {
  askReply,
  askThread,
  commentsOf,
  firstComment,
  pathOf,
  saying,
  startThread,
} from './support/talk.ts';

let first: TestServer;
let second: TestServer;
let aylin: Client;
let jonas: Client;
let board: Id;
let note: Id;

beforeAll(async () => {
  first = await startServer();
  second = await startServer({ databaseUrl: first.databaseUrl });
  [aylin, jonas] = await Promise.all([first.signIn('aylin'), second.signIn('jonas')]);
});

/** Aylin has made the note, and Jonas uses the other instance. */
beforeEach(async () => {
  board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'comment');
  note = randomUUID();
  await submit(newNote(note));
});

afterAll(async () => {
  await Promise.all([first.close(), second.close()]);
});

async function submit(...operations: Operation[]): Promise<TransactionResult[]> {
  const { copy, leave } = await first.app.get(Documents).follow(board, () => undefined);
  try {
    return await copy.submit(accountOf('aylin'), [transaction(...operations)]);
  } finally {
    leave();
  }
}

/** Takes the creation back, as the browser asks for it. */
async function undoCreation(): Promise<TransactionResult[]> {
  const { seq } = await first.app.get(Documents).standOf(board);
  return submit({ op: 'delete', object: note, ifUnchangedSince: seq, unlessDiscussed: true });
}

async function isThere(): Promise<boolean> {
  return (await first.app.get(Documents).existing(board, [note])).has(note);
}

it('ZFL-13 AK2: with a comment of somebody else should keep the object and say so', async () => {
  const thread = await startThread(jonas, board, saying('Why?'), { type: 'object', object: note });

  const results = await undoCreation();

  expect(results).toMatchObject([
    { status: 'accepted', overruled: [{ object: note, cause: 'changed' }] },
  ]);
  expect((await commentsOf(jonas, board)).threads).toEqual([thread]);
});

it('ZFL-13 AK2: with a comment saved while the undo waits should keep the object', async () => {
  const anchor = { type: 'object', object: note } as const;

  await queueBehindLock<unknown>(first.database, board, [
    () => askThread(jonas, board, saying('Why?'), { anchor }),
    undoCreation,
  ]);

  expect(await isThere()).toBe(true);
  expect((await commentsOf(jonas, board)).threads).toHaveLength(1);
});

it('ZFL-13 AK2: with only own and deleted comments should take the object away', async () => {
  const anchor = { type: 'object', object: note } as const;
  await startThread(aylin, board, saying('Mine'), anchor);
  const thread = await startThread(jonas, board, saying('Oops'), anchor);
  await jonas.request('DELETE', pathOf(board, thread, firstComment(thread)));

  const results = await undoCreation();

  expect(results).toMatchObject([{ status: 'accepted', overruled: [] }]);
  expect(await isThere()).toBe(false);
});

it('ZUS-07 AK2: with a commented object deleted on purpose should let it go', async () => {
  await startThread(jonas, board, saying('Why?'), { type: 'object', object: note });
  const { seq } = await first.app.get(Documents).standOf(board);

  // Without a connection, every deletion gets such a condition.
  await submit({ op: 'delete', object: note, ifUnchangedSince: seq });

  expect(await isThere()).toBe(false);
});

it('ZUS-07 AK1: with the object deleted while a comment waits should refuse the comment', async () => {
  const anchor = { type: 'object', object: note } as const;
  const thread = await startThread(jonas, board, saying('First'), anchor);
  const statuses: number[] = [];

  await queueBehindLock<unknown>(first.database, board, [
    () => submit({ op: 'delete', object: note }),
    async () => statuses.push((await askThread(jonas, board, saying('New'), { anchor })).status),
    async () => statuses.push((await askReply(jonas, board, thread.id, saying('Reply'))).status),
  ]);

  expect(statuses).toEqual([404, 404]);
});
