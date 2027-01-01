import { randomUUID } from 'node:crypto';
import {
  boardDocumentSchema,
  type BoardObject,
  type Id,
  type Presence,
  type SentTransaction,
  type TransactionResult,
} from '@zukumi/model';
import {
  readingMs,
  workshopStateSchema,
  type RoundSettings,
  type WorkshopState,
} from '@zukumi/model/service';
import { Logger } from '@nestjs/common';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { lockBoard } from '../src/access/board-access.ts';
import { Bus } from '../src/bus/bus.ts';
import type { Database } from '../src/database/database.ts';
import { insertRound } from '../src/rounds/round-store.ts';
import { Workshops } from '../src/workshop/workshops.ts';
import { newNote, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { countWaiting } from './support/locks.ts';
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
export async function announceUnheard(board: Id, database?: Database): Promise<void> {
  await insertRound(database ?? first.database, board, {
    settings: { ...wholeView, area: { type: 'board' } },
    place: { rect: null, from: null },
    now: new Date(first.now()),
  });
}

/** As if the news of any change to the workshop got lost on the way to every instance. */
export async function changeUnheard(board: Id): Promise<void> {
  await sql`
    update board set workshop_version = workshop_version + 1 where id = ${board}
  `.execute(first.database);
}

/** Announces a round in time, but saves it only when every instance waits to end the mode before it. */
export async function announceLate(board: Id, whileWaiting: () => void): Promise<void> {
  await first.database.transaction().execute(async (starting) => {
    await lockBoard(starting, board);
    await announceUnheard(board, starting);
    advance(readingMs);
    await vi.waitUntil(async () => (await countWaiting(starting)) === 2, patience);
    whileWaiting();
  });
}

/** Holds up every instance after it has read the rounds, lets time pass, and lets them go on. */
export async function advanceWhileReading(board: Id, milliseconds: number): Promise<void> {
  await first.database.transaction().execute(async (holding) => {
    await sql`lock table vote in access exclusive mode`.execute(holding);
    await sql`
      update board set workshop_version = workshop_version + 1 where id = ${board}
    `.execute(first.database);
    await vi.waitUntil(async () => {
      const { rows } = await sql`
        select from pg_locks
        where relation = 'vote'::regclass and not granted
          and database = (select oid from pg_database where datname = current_database())
      `.execute(holding);
      return rows.length === 2;
    }, patience);
    advance(milliseconds);
  });
}

/** What a look at the workshop tells that began before the next round was saved, and goes on afterwards. */
export async function announceWhileReading(board: Id): Promise<WorkshopState> {
  const { reading } = await first.database.transaction().execute(async (holding) => {
    await sql`lock table workshop in access exclusive mode`.execute(holding);
    // A request would already wait where the right is checked, and then read everything afresh.
    const started = first.app.get(Workshops).lookAt(board);
    await vi.waitUntil(async () => (await countWaiting(holding)) === 1, patience);
    await announceUnheard(board);
    advance(readingMs);
    // Wrapped, because the transaction would wait for the promise itself.
    return { reading: started };
  });
  return (await reading).state;
}

/**
 * As if the database refused to tell about rounds. The work gets a function that waits until every
 * instance has tried in vain to read them.
 */
export async function withUnreadableRounds<T>(
  work: (untilTried: () => Promise<void>) => Promise<T>,
): Promise<T> {
  const warning = vi.spyOn(Logger.prototype, 'warn');
  // Every instance has a logger of its own.
  const failuresOf = (logger: unknown): number =>
    warning.mock.calls.filter(
      ([text], index) =>
        text === 'background task failed' && warning.mock.contexts[index] === logger,
    ).length;
  await sql`alter table round rename to unreadable_round`.execute(first.database);
  try {
    return await work(async () => {
      warning.mockClear();
      // The round and the workshop fail apart from each other, so once would not be enough.
      await vi.waitUntil(() => {
        const failing = [...new Set(warning.mock.contexts)].filter((each) => failuresOf(each) >= 2);
        return failing.length === 2;
      }, patience);
    });
  } finally {
    await sql`alter table unreadable_round rename to round`.execute(first.database);
    warning.mockRestore();
  }
}

/** Lets every look at the rounds wait until the work is done. */
export async function withLockedRounds(work: () => Promise<void>): Promise<void> {
  await first.database.transaction().execute(async (holding) => {
    await sql`lock table round in access exclusive mode`.execute(holding);
    await work();
  });
}

/**
 * Lets every instance look at the rounds twice, both times for very long. The work begins when only the
 * second look still takes.
 */
export async function withLaterLookLocked(
  board: Id,
  untilLate: () => Promise<void>,
  work: () => Promise<void>,
): Promise<void> {
  const look = (): void => {
    first.app.get(Bus).tellBoard(board, { type: 'workshop', version: 0 });
  };
  await first.database.transaction().execute(async (later) => {
    let locked: Promise<unknown> = Promise.resolve();
    await withLockedRounds(async () => {
      look();
      await vi.waitUntil(async () => (await countLooks()) === 2, patience);
      look();
      await untilLate();
      // Gets its turn after the first look, and the second one waits behind it.
      locked = sql`lock table round in access exclusive mode`.execute(later);
      await vi.waitUntil(async () => (await countWaitingFor('lock table round%')) === 1, patience);
    });
    await locked;
    await vi.waitUntil(async () => (await countLooks()) === 2, patience);
    await work();
  });
}

/** Instances that wait to read their rounds. A look at the workshop waits with another query, for one round. */
function countLooks(): Promise<number> {
  return countWaitingFor('select * from "round"%order by "starts_at" desc');
}

async function countWaitingFor(query: string): Promise<number> {
  const { rows } = await sql`
    select from pg_stat_activity
    where datname = current_database() and wait_event_type = 'Lock' and query like ${query}
  `.execute(first.database);
  return rows.length;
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

/** Sends the change and waits for the answer to exactly this one. */
export async function submit(
  connection: LiveConnection,
  change: SentTransaction,
): Promise<TransactionResult> {
  connection.send({ type: 'transactions', transactions: [change] });
  const { results } = await connection.next('results', (message) =>
    message.results.some((result) => result.transaction === change.id),
  );
  const result = results.find(({ transaction: id }) => id === change.id);
  if (result === undefined) throw new Error('The answer is about another change');
  return result;
}

/** With a round, as a browser does that has made the note during it and sends it later. */
export async function addOpenNote(connection: LiveConnection, unnamedBy?: Id): Promise<Id> {
  const note = randomUUID();
  const { status } = await submit(connection, {
    ...transaction(newNote(note)),
    ...(unnamedBy !== undefined && { unnamedBy }),
  });
  if (status !== 'accepted') throw new Error('The note was refused');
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
