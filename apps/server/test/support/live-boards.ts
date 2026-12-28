import { randomUUID } from 'node:crypto';
import type {
  Id,
  Presence,
  PresentPerson,
  Right,
  Transaction,
  TransactionResult,
} from '@zukumi/model';
import { newNote, newText, transaction } from './changes.ts';
import type { Client } from './client.ts';
import { LiveConnection } from './live.ts';
import { accountOf, startServer, type TestServer } from './server.ts';

export const hidden: Presence = { pointer: null, selection: [], writing: null, moving: null };

export let first: TestServer;

export let second: TestServer;

export let aylin: Client;

export let jonas: Client;

let opened: LiveConnection[] = [];

export async function signInJonasAgain(): Promise<void> {
  jonas = await second.signIn('jonas');
}

export async function open(
  client: Client,
  board: string,
  origin?: string | null,
): Promise<LiveConnection> {
  const connection = await LiveConnection.open(client, board, {
    ...(origin !== undefined && { origin }),
  });
  opened.push(connection);
  return connection;
}

export async function join(client: Client, board: Id): Promise<LiveConnection> {
  const connection = await LiveConnection.join(client, board);
  opened.push(connection);
  return connection;
}

/** Waits until somebody sees a connection, from the welcome or later. */
export function personOn(observer: LiveConnection, connection: Id): Promise<PresentPerson> {
  return observer.until('the other person', () =>
    [
      ...observer.of('welcome').flatMap(({ people }) => people),
      ...observer.of('presence').flatMap(({ joined }) => joined),
    ].find((person) => person.connection === connection),
  );
}

/** Waits until the pointer of a connection has reached a place. */
export function pointerAt(observer: LiveConnection, connection: Id, x: number): Promise<Presence> {
  return observer.until(`the pointer at ${String(x)}`, () =>
    [
      ...observer.of('welcome').flatMap(({ people }) => people),
      ...observer.of('presence').flatMap(({ changed, joined }) => [...changed, ...joined]),
    ]
      .filter((person) => person.connection === connection)
      .map(({ presence }) => presence)
      .find(({ pointer }) => pointer?.x === x),
  );
}

/** Everything sent before has arrived on both sides. */
export function roundTrip({ socket }: LiveConnection): Promise<void> {
  return new Promise((resolve) => {
    socket.once('pong', () => {
      resolve();
    });
    socket.ping();
  });
}

/** One slow moment of a busy machine must not decide the test. The measurement checks Q-10, Q-11. */
export function median(values: readonly number[]): number {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;
}

export async function sharedBoard(right: Right = 'edit'): Promise<Id> {
  const board = await aylin.createBoard();
  if (right !== 'none') await aylin.share(board, accountOf('jonas'), right);
  return board;
}

/** The numbers of the entries in the order in which they have arrived. */
export function sixtyEntries(connection: LiveConnection): Promise<number[]> {
  return connection.until('60 entries', () => {
    const numbers = connection
      .of('entries')
      .flatMap(({ entries }) => entries.map(({ seq }) => seq));
    return numbers.length >= 60 ? numbers : undefined;
  });
}

/** As many changes as fit into the largest messages, each a note with a long text. */
export function largeMessages(count: number): Transaction[][] {
  return Array.from({ length: count }, () =>
    Array.from({ length: 80 }, () => {
      const note = randomUUID();
      return transaction(newNote(note), newText(note, 'a'.repeat(9_000)));
    }),
  );
}

interface LargeQueue {
  readonly connection: LiveConnection;
  readonly sent: readonly Id[];
  readonly results: readonly TransactionResult[];
}

/** Sends more than the server reads at once and waits until each change has an answer. */
export async function sendLargeQueue(right: Right): Promise<LargeQueue> {
  const connection = await join(jonas, await sharedBoard(right));
  const messages = largeMessages(6);
  const sent = messages.flat().map(({ id }) => id);
  for (const transactions of messages) connection.send({ type: 'transactions', transactions });
  const results = await connection.until('all answers', () => {
    const answers = connection.of('results').flatMap((message) => message.results);
    return answers.length < sent.length ? undefined : answers;
  });
  return { connection, sent, results };
}

export async function setUp(): Promise<void> {
  first = await startServer();
  second = await startServer({ databaseUrl: first.databaseUrl });
  [aylin, jonas] = await Promise.all([first.signIn('aylin'), second.signIn('jonas')]);
}

export async function reset(): Promise<void> {
  for (const { socket } of opened) socket.terminate();
  await Promise.all(opened.map(({ closed }) => closed));
  opened = [];
}

export async function tearDown(): Promise<void> {
  await Promise.all([first.close(), second.close()]);
}
