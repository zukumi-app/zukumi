import { randomUUID } from 'node:crypto';
import {
  boardDocumentSchema,
  kinds,
  limits,
  type BoardDocument,
  type Id,
  type Operation,
} from '@zukumi/model';
import type { HiddenNoteDraft, RoundSettings } from '@zukumi/model/service';
import { sql } from 'kysely';
import { vi } from 'vitest';
import { newNote, newText, richText, transaction } from './changes.ts';
import type { Client } from './client.ts';
import { LiveConnection, type MessageOf } from './live.ts';
import { countWaiting } from './locks.ts';
import { startRound } from './rounds.ts';
import { accountOf, startServer, type TestServer } from './server.ts';

export const announcementMs = 5_000;

/** Countdown and the time for last versions. */
export const untilRevealMs = 6_000;

export const lateInCountdownMs = 4_000;

/** From then on others may take over the moderation. */
export const goneForMs = 2 * 60_000 + 1;

export const patience = { timeout: 10_000, interval: 20 };

export const wholeBoard = { type: 'board' } as const;

/** Too large to be part of a time by chance, as seconds with their fraction would be. */
export const pointer = { x: 1_234.25, y: 5_678.75 };

/** Refused as soon as somebody looks at it. */
export const tooLong = richText('a'.repeat(12_001));

export const oneLook = { format: 'normal', scale: 1, color: 'straw' } as const;

export const anonymous = { names: 'anonymous', others: 'count', look: oneLook } as const;

export let first: TestServer;

export let second: TestServer;

/** Owner of every board, moderates on the first instance. */
export let aylin: Client;

/** Writes on the second instance. */
export let jonas: Client;

let opened: LiveConnection[] = [];

export function advance(milliseconds: number): void {
  for (const server of [first, second]) server.advanceTime(milliseconds);
}

export async function join(client: Client, board: Id): Promise<LiveConnection> {
  const connection = await LiveConnection.join(client, board);
  opened.push(connection);
  return connection;
}

export async function sharedBoard(right = 'edit'): Promise<Id> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), right);
  return board;
}

interface Running {
  readonly board: Id;
  readonly round: Id;
  readonly reader: LiveConnection;
  readonly writer: LiveConnection;
}

/** A round that has begun, with somebody writing on the other instance. */
export async function runningRound(settings: Partial<RoundSettings> = {}): Promise<Running> {
  const board = await sharedBoard();
  const reader = await join(aylin, board);
  const writer = await join(jonas, board);
  const { id: round } = await startRound(aylin, board, settings);
  advance(announcementMs);
  return { board, round, reader, writer };
}

export function read(board: Id, client = aylin): Promise<BoardDocument> {
  return client.get(`/api/boards/${board}/document`, boardDocumentSchema);
}

/** Ends the round and lets the clock run until its notes are due. */
export async function reveal(board: Id, round: Id): Promise<void> {
  await aylin.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);
  advance(untilRevealMs);
}

export function revealed(connection: LiveConnection): Promise<MessageOf<'entries'>> {
  return connection.next('entries', ({ entries }) =>
    entries.some(({ shownAt }) => shownAt !== undefined),
  );
}

export async function untilRevealed(round: Id): Promise<void> {
  await vi.waitUntil(async () => {
    const { rows } = await sql`
      select from round where id = ${round} and shown_at is not null
    `.execute(first.database);
    return rows.length === 1;
  }, patience);
}

/** Changes the board openly and makes sure that the server has saved it. */
export async function submit(connection: LiveConnection, operations: Operation[]): Promise<void> {
  const change = transaction(...operations);
  connection.send({ type: 'transactions', transactions: [change] });
  const { results } = await connection.next('results', (message) =>
    message.results.some((result) => result.transaction === change.id),
  );
  if (results.some(({ status }) => status !== 'accepted')) {
    throw new Error('The change was not saved');
  }
}

export async function countRows(table: string): Promise<number> {
  const { rows } = await sql`select from ${sql.table(table)}`.execute(first.database);
  return rows.length;
}

const locked = randomUUID();

const framed = randomUUID();

const lockedNote = [newNote(locked, { locked: true }), newText(locked, 'Agreed')];

const frameWithNote = [
  {
    op: 'create',
    object: framed,
    kind: 'frame',
    props: { ...kinds.frame.defaults(), x: 3_000, y: 0, order: 'V00000' },
  },
  newNote(randomUUID(), { x: 3_100, y: 100, parent: framed }),
] satisfies Operation[];

export interface Taken {
  readonly id: Id;
  /** Changes of the board, one after the other, that have used the id. */
  readonly changes: readonly Operation[][];
}

export const byLocked: Taken = { id: locked, changes: [lockedNote] };

export const byFrame: Taken = { id: framed, changes: [frameWithNote] };

export const byDeleted: Taken = {
  id: locked,
  changes: [lockedNote, [{ op: 'delete', object: locked }]],
};

/** A round in which Jonas may only add one more note. */
export async function almostFullRound(): Promise<Pick<Running, 'round' | 'writer'>> {
  const { round, writer } = await runningRound({ others: 'count' });
  await sql`
    insert into hidden_note (round_id, id, owner, version, place, look)
    select ${round}::uuid, gen_random_uuid(),
      decode(replace(${accountOf('jonas')}::text, '-', ''), 'hex'), 1, '{}'::jsonb, '{}'::jsonb
    from generate_series(1, ${limits.hiddenNotesPerPerson - 1}::int)
  `.execute(first.database);
  return { round, writer };
}

/** Sends notes so that the server handles all of them before any is stored. Gives every answer. */
export async function saveTogether(
  writer: LiveConnection,
  notes: readonly HiddenNoteDraft[],
): Promise<string[]> {
  await first.database.transaction().execute(async (lock) => {
    // Everybody can count the notes, but nobody can add one yet.
    await sql`lock table hidden_note in share mode`.execute(lock);
    for (const note of notes) writer.send({ type: 'hidden_note', note });
    await vi.waitUntil(async () => (await countWaiting(lock)) === notes.length, patience);
  });
  return writer.until('an answer to every note', () => {
    const answers = writer.of('hidden_results').flatMap(({ results }) => results);
    return answers.length < notes.length
      ? undefined
      : answers.map(({ status }) => status).toSorted();
  });
}

/** Puts a content directly where a hidden note is stored, as an older version could have accepted it. */
export async function store(note: Id, content: unknown): Promise<void> {
  await sql`
    update hidden_note set content = ${JSON.stringify(content)}::jsonb where id = ${note}
  `.execute(first.database);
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
