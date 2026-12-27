import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { Browser } from './support/browser.ts';
import { newNote, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';
import { firstComment, pathOf, reply, saying, startThread } from './support/talk.ts';

let first: TestServer;
let second: TestServer;
let aylin: Client;
let jonas: Client;
let board: Id;
let opened: LiveConnection[] = [];

beforeAll(async () => {
  first = await startServer();
  second = await startServer({ databaseUrl: first.databaseUrl });
  [aylin, jonas] = await Promise.all([first.signIn('aylin'), second.signIn('jonas')]);
});

beforeEach(async () => {
  board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'comment');
});

afterEach(async () => {
  for (const { socket } of opened) socket.terminate();
  await Promise.all(opened.map(({ closed }) => closed));
  opened = [];
});

afterAll(async () => {
  await Promise.all([first.close(), second.close()]);
});

/** Resolves when every later change is certain to arrive. */
async function join(client: Client): Promise<LiveConnection> {
  const connection = await LiveConnection.join(client, board);
  opened.push(connection);
  await connection.next('notified');
  return connection;
}

it('ZUS-07 AK3: with a comment on one instance should reach people on the other', async () => {
  const there = await join(jonas);

  const thread = await startThread(aylin, board, saying('Hello'));

  const message = await there.next('threads');
  expect(message).toMatchObject({ threads: [thread], removed: [] });
  expect(message.people.map(({ id }) => id)).toEqual([accountOf('aylin')]);
});

it('ZUS-08 AK2: with a mention should tell only that person at once', async () => {
  const [here, there] = [await join(aylin), await join(jonas)];
  const before = there.of('notified').at(-1)?.unread ?? 0;

  await startThread(aylin, board, saying('Look', accountOf('jonas')));

  await there.next('notified', ({ unread }) => unread === before + 1);
  await here.next('threads');
  expect(here.of('notified')).toHaveLength(1);
});

it('ZUS-07 AK3: with the last comment deleted should take the thread away', async () => {
  const thread = await startThread(aylin, board, saying('Oops'));
  const there = await join(jonas);

  await aylin.request('DELETE', pathOf(board, thread, firstComment(thread)));

  const message = await there.next('threads');
  expect(message).toMatchObject({ threads: [], removed: [thread.id] });
});

it('ZUS-07 AK2: with an object gone and back should take its comments along', async () => {
  const browser = await Browser.open(aylin, board);
  opened.push(browser.connection);
  const note = randomUUID();
  const creation = transaction(newNote(note));
  browser.submit(creation);
  await expect.poll(() => browser.results.has(creation.id)).toBe(true);
  const thread = await startThread(aylin, board, saying('Why?'), { type: 'object', object: note });
  const there = await join(jonas);

  browser.submit(transaction({ op: 'delete', object: note }));
  await there.next('threads', ({ removed }) => removed.includes(thread.id));
  browser.submit(transaction({ op: 'restore', object: note }));

  const back = await there.next('threads', ({ threads }) => threads.length > 0);
  expect(back.threads).toEqual([thread]);
});

it('ZUS-07 AK3: with several changes at once should end with the newest version', async () => {
  const { id } = await startThread(aylin, board, saying('Start'));
  const there = await join(jonas);

  await Promise.all(
    Array.from({ length: 10 }, (_, index) => reply(aylin, board, id, saying(String(index)))),
  );

  const last = await there.next('threads', ({ threads }) => threads[0]?.comments.length === 11);
  expect(last.threads[0]?.version).toBe(11);
});
