import { randomUUID } from 'node:crypto';
import { boardDocumentSchema, type BoardObject, type Id, type Presence } from '@zukumi/model';
import {
  readingMs,
  workshopStateSchema,
  type RoundSettings,
  type WorkshopState,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { insertRound } from '../src/rounds/round-store.ts';
import { newNote, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { startRound, wholeView } from './support/rounds.ts';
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

async function signIn(): Promise<void> {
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

/** As if the news of it got lost on the way to every instance. */
export async function announceUnheard(board: Id): Promise<void> {
  const { serverTime } = await stateFor(aylin, board);
  await insertRound(first.database, board, {
    settings: { ...wholeView, area: { type: 'board' } },
    place: { rect: null, from: null },
    now: new Date(serverTime),
  });
}

/** Nobody would still be signed in if the clock went on that far. */
export async function shiftReveal(round: Id, since: string): Promise<void> {
  await sql`
    update round set shown_at = shown_at - ${since}::interval where id = ${round}
  `.execute(first.database);
}

/** Everybody has read what the last round has brought. */
export function endIncognito(): void {
  advance(readingMs);
}

/** Every instance notices by itself that the time is over, so the first movements may be too early. */
export async function pointUntilSeen(
  from: LiveConnection,
  by: LiveConnection,
  presence: Presence,
): Promise<void> {
  await vi.waitUntil(() => {
    from.send({ type: 'presence', presence });
    return by
      .of('presence')
      .some(({ changed }) =>
        changed.some((person) => person.presence.pointer?.x === presence.pointer?.x),
      );
  }, patience);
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

/** With a round, as a browser does that has made the note during it and sends it later. */
export async function addOpenNote(connection: LiveConnection, unnamedBy?: Id): Promise<Id> {
  const note = randomUUID();
  const made = { ...transaction(newNote(note)), ...(unnamedBy !== undefined && { unnamedBy }) };
  connection.send({ type: 'transactions', transactions: [made] });
  const { results } = await connection.next('results', (message) =>
    message.results.some((result) => result.transaction === made.id),
  );
  if (results.some(({ status }) => status !== 'accepted')) throw new Error('The note was refused');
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
    const now = Date.now();
    for (const server of [first, second]) server.stopTime(now);
  });

  beforeEach(signIn);

  afterEach(async () => {
    for (const { socket } of opened) socket.terminate();
    await Promise.all(opened.map(({ closed }) => closed));
    opened = [];
  });

  afterAll(async () => {
    await Promise.all([first.close(), second.close()]);
  });
}
