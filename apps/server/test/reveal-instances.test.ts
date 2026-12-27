import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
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

/** A round with three hidden notes that begins at once and has an end chosen by the test. */
async function writtenRound(instance: ServerProcess) {
  const aylin = await signIn(instance.url, 'aylin');
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  const { id: round } = await startRound(aylin, board, { others: 'count' });
  const writer = await join(aylin, board);
  for (const x of [0, 300, 600]) await save(writer, hiddenNote(round, { place: { x, y: 0 } }));
  return { board, round };
}

/** As if the countdown had ended now. */
async function letTimeRunOut(round: Id): Promise<void> {
  await sql`
    update round set starts_at = now() - interval '1 minute', ends_at = now() - interval '6 seconds'
    where id = ${round}
  `.execute(database);
}

async function reveals(board: Id): Promise<{ notes: number }[]> {
  const { rows } = await sql<{ notes: number }>`
    select jsonb_array_length(operations) as notes from board_entry
    where board_id = ${board} and shown_at is not null
  `.execute(database);
  return rows;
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
  let written: { board: Id; round: Id };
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
    const { board, round } = written;

    await vi.waitUntil(async () => (await reveals(board)).length > 0, patience);

    const revealedAfter = Date.now() - failedAt;
    await giveAnotherChance(other, round);
    const left = await sql`select from hidden_note where round_id = ${round}`.execute(database);
    expect(await reveals(board)).toEqual([{ notes: 3 }]);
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
  const { board, round } = await writtenRound(first);
  const reader = await join(await signIn(second.url, 'jonas'), board);

  await letTimeRunOut(round);

  const { entries } = await reader.next('entries', undefined, 20_000);
  expect(entries).toMatchObject([{ operations: { length: 3 } }]);
  expect(await reveals(board)).toEqual([{ notes: 3 }]);
  expect(await attemptsFor(round)).toBe(1);
});
