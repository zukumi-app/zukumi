import { randomUUID } from 'node:crypto';
import {
  boardDocumentSchema,
  plainText,
  type BoardObject,
  type EntryOperation,
  type Id,
} from '@zukumi/model';
import { sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { richText, textOf } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { Processes, type ServerProcess } from './support/processes.ts';
import { hiddenNote, save, startRound } from './support/rounds.ts';
import { accountOf, createDemoDatabase, signIn } from './support/server.ts';

const patience = { timeout: 30_000, interval: 20 };
let database: Database;
let processes: Processes;
let databaseUrl: string;
let opened: LiveConnection[] = [];

beforeEach(async () => {
  databaseUrl = await createDemoDatabase();
  database = connect(databaseUrl);
  processes = await Processes.create();
});

afterEach(async () => {
  for (const { socket } of opened) socket.terminate();
  opened = [];
  await processes.cleanUp();
  await database.destroy();
});

async function join(client: Client, board: Id): Promise<LiveConnection> {
  const connection = await LiveConnection.join(client, board);
  opened.push(connection);
  return connection;
}

interface Written {
  readonly id: Id;
  readonly text: string;
  readonly color: 'mint' | 'straw' | 'sky';
}

/** What makes the notes on the board different from each other, in the order of their ids. */
function contentsOf(objects: readonly BoardObject[]) {
  return inOrder(
    objects.map((object) => ({
      id: object.id,
      text: plainText(textOf(object).content),
      color: 'color' in object.props ? object.props.color : null,
    })),
  );
}

function inOrder<T extends { readonly id: Id }>(notes: readonly T[]): T[] {
  return notes.toSorted((a, b) => a.id.localeCompare(b.id));
}

/** A round with three different hidden notes that begins at once and has an end chosen by the test. */
async function writtenRound(instance: ServerProcess) {
  const aylin = await signIn(instance.url, 'aylin');
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  const { id: round } = await startRound(aylin, board, { others: 'count' });
  const writer = await join(aylin, board);
  const notes: Written[] = [
    { id: randomUUID(), text: 'Soup for everybody', color: 'mint' },
    { id: randomUUID(), text: 'Bread from next door', color: 'straw' },
    { id: randomUUID(), text: 'Plums if there are any', color: 'sky' },
  ];
  for (const [index, { id, text, color }] of notes.entries()) {
    const look = { format: 'normal', scale: 1, color } as const;
    const place = { x: index * 300, y: 0 };
    await save(writer, hiddenNote(round, { id, place, look, content: richText(text) }));
  }
  return { board, round, notes: inOrder(notes) };
}

/** As if the countdown had ended now. */
async function letTimeRunOut(round: Id): Promise<void> {
  await sql`
    update round set starts_at = now() - interval '1 minute', ends_at = now() - interval '6 seconds'
    where id = ${round}
  `.execute(database);
}

/** The notes each reveal has put on the board. Anything else it has done fails the test. */
async function reveals(board: Id) {
  const { rows } = await sql<{ operations: EntryOperation[] }>`
    select operations from board_entry
    where board_id = ${board} and shown_at is not null
  `.execute(database);
  return rows.map(({ operations }) => notesIn(operations));
}

function notesIn(operations: readonly EntryOperation[]) {
  return contentsOf(
    operations.map((operation) => {
      if (operation.op !== 'create') throw new Error('The reveal has changed something else');
      return operation.object;
    }),
  );
}

/** As a browser gets the board that opens it now. */
async function loaded({ url }: ServerProcess, board: Id) {
  const client = await signIn(url, 'jonas');
  const { objects } = await client.get(`/api/boards/${board}/document`, boardDocumentSchema);
  return contentsOf(objects);
}

/** How often somebody has claimed the round. */
async function attemptsFor(round: Id): Promise<number> {
  const { attempts } = await database
    .selectFrom('round')
    .select('attempts')
    .where('id', '=', round)
    .executeTakeFirstOrThrow();
  return attempts;
}

/**
 * Older rounds are claimed first. Once a younger one is revealed, the instance has had the chance to
 * claim the given one again.
 */
async function giveAnotherChance(instance: ServerProcess, round: Id): Promise<void> {
  await sql`update round set claimed_until = null where id = ${round}`.execute(database);
  const younger = await writtenRound(instance);
  await letTimeRunOut(younger.round);
  await vi.waitUntil(async () => (await reveals(younger.board)).length > 0, patience);
}

describe.each([
  ['reveal.claimed', 2],
  ['reveal.before_commit', 2],
  ['reveal.after_commit', 1],
  ['reveal.before_publish', 1],
])('with the instance ending at %s', (stopAt, attempts) => {
  let written: Awaited<ReturnType<typeof writtenRound>>;
  let failedAt: number;
  let other: ServerProcess;

  beforeEach(async () => {
    const failing = await processes.startServer(databaseUrl, { TEST_STOP_AT: stopAt });
    written = await writtenRound(failing);
    await letTimeRunOut(written.round);
    await failing.exited;
    failedAt = Date.now();
    other = await processes.startServer(databaseUrl);
  });

  it(`WRK-06 AK4: with the instance ending at ${stopAt} should reveal everything exactly once`, async () => {
    const { board, round, notes } = written;

    await vi.waitUntil(async () => (await reveals(board)).length > 0, patience);

    const revealedAfter = Date.now() - failedAt;
    await giveAnotherChance(other, round);
    const left = await sql`select from hidden_note where round_id = ${round}`.execute(database);
    expect(await reveals(board)).toEqual([notes]);
    await expect.poll(() => loaded(other, board), patience).toEqual(notes);
    expect(await attemptsFor(round)).toBe(attempts);
    expect(left.rows).toEqual([]);
    expect(revealedAfter).toBeLessThan(15_000);
  });
});

it('WRK-06 AK1, AK4: with two instances looking for due rounds should reveal each one once', async () => {
  const [first, second] = await Promise.all([
    processes.startServer(databaseUrl),
    processes.startServer(databaseUrl),
  ]);
  const { board, round, notes } = await writtenRound(first);
  const reader = await join(await signIn(second.url, 'jonas'), board);

  await letTimeRunOut(round);

  const { entries } = await reader.next('entries', undefined, 20_000);
  expect(entries.map(({ operations }) => notesIn(operations))).toEqual([notes]);
  expect(await reveals(board)).toEqual([notes]);
  await expect.poll(() => loaded(second, board), patience).toEqual(notes);
  expect(await attemptsFor(round)).toBe(1);
});
