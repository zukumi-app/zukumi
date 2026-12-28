import { randomUUID } from 'node:crypto';
import { boardDocumentSchema, type BoardObject, type Id, type Presence } from '@zukumi/model';
import { workshopStateSchema, type RoundSettings, type WorkshopState } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { newNote, transaction } from './support/changes.ts';
import type { Answer, Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { startRound } from './support/rounds.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

export const announcementMs = 5_000;
export const untilRevealMs = 6_000;
export const patience = { timeout: 10_000, interval: 20 };
export const center = { x: 1_234, y: -567 };
export const nothing: Presence = { pointer: null, selection: [], writing: null, moving: null };
let first: TestServer;
let second: TestServer;
/** Owner of every board, moderates on the first instance. */
export let aylin: Client;
/** May edit, on the second instance. */
export let jonas: Client;
/** May only look. */
export let emil: Client;
let opened: LiveConnection[] = [];

export async function signInAgain(): Promise<void> {
  [aylin, jonas, emil] = await Promise.all([
    first.signIn('aylin'),
    second.signIn('jonas'),
    second.signIn('emil'),
  ]);
}

export function advance(milliseconds: number): void {
  for (const server of [first, second]) server.advanceTime(milliseconds);
}

export async function join(client: Client, board: Id): Promise<LiveConnection> {
  const connection = await LiveConnection.join(client, board);
  opened.push(connection);
  return connection;
}

export function stateFor(client: Client, board: Id): Promise<WorkshopState> {
  return client.get(`/api/boards/${board}/workshop`, workshopStateSchema);
}

interface ShownRound {
  readonly board: Id;
  readonly round: Id;
  readonly moderating: LiveConnection;
  readonly writing: LiveConnection;
}

export async function shownRound(settings: Partial<RoundSettings> = {}): Promise<ShownRound> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await aylin.share(board, accountOf('emil'), 'view');
  const [moderating, writing] = [await join(aylin, board), await join(jonas, board)];
  return { board, round: await showAnother(board, settings), moderating, writing };
}

/** Starts a round and waits until its notes are shown. */
export async function showAnother(board: Id, settings: Partial<RoundSettings> = {}): Promise<Id> {
  const { id: round } = await startRound(aylin, board, { center, ...settings });
  advance(announcementMs);
  await aylin.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);
  advance(untilRevealMs);
  await vi.waitUntil(async () => {
    const { rows } = await sql`
      select from round where id = ${round} and shown_at is not null
    `.execute(first.database);
    return rows.length === 1;
  }, patience);
  advance(1_000);
  return round;
}

export function turnOff(client: Client, board: Id, round: Id): Promise<Answer> {
  return client.request('POST', `/api/boards/${board}/rounds/${round}/off`);
}

/** Whoever comes later proves that everything sent before would have arrived. */
export async function untilSentBefore(
  reader: LiveConnection,
  client: Client,
  board: Id,
): Promise<void> {
  const late = await join(client, board);
  const { connection } = await late.next('welcome');
  await reader.next('presence', ({ joined }) =>
    joined.some((person) => person.connection === connection),
  );
}

export async function addOpenNote(connection: LiveConnection): Promise<Id> {
  const note = randomUUID();
  connection.send({ type: 'transactions', transactions: [transaction(newNote(note))] });
  const { results } = await connection.next('results');
  if (results[0]?.status !== 'accepted') throw new Error('The note was refused');
  return note;
}

export async function objectOn(board: Id, id: Id): Promise<BoardObject | undefined> {
  const { objects } = await aylin.get(`/api/boards/${board}/document`, boardDocumentSchema);
  return objects.find((object) => object.id === id);
}

/** Has to be called at the top of every file with tests. */
export function prepareTests(): void {
  beforeAll(async () => {
    first = await startServer();
    second = await startServer({ databaseUrl: first.databaseUrl });
  });

  // Sessions end earlier than a mode that nobody turns off.
  beforeEach(signInAgain);

  afterEach(async () => {
    for (const { socket } of opened) socket.terminate();
    await Promise.all(opened.map(({ closed }) => closed));
    opened = [];
  });

  afterAll(async () => {
    await Promise.all([first.close(), second.close()]);
  });
}
