import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Id } from '@zukumi/model';
import type { RoundSettings } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { moveRecords, readRecords, type RecoveryRecord } from '../src/recovery/recovery-list.ts';
import { replayRecords, type Replayed } from '../src/recovery/replay.ts';
import { createDatabase } from './database.ts';
import { richText } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { dump, load } from './support/dumps.ts';
import { tablesWith } from './support/keeper.ts';
import { LiveConnection } from './support/live.ts';
import { hiddenNote, save, startRound } from './support/rounds.ts';
import { startServer, type TestServer } from './support/server.ts';

const kept = 'Quince jelly for everybody';
const withdrawn = 'Rhubarb that nobody should see';
const backBefore = 'Medlar back before the backup';
const backAfter = 'Damson back after the backup';
const changed = 'Cloudberry with a second part';
const nameless = 'Loganberry of nobody';
const revealed = 'Mulberry everybody has seen';
let directory: string;
let before: TestServer;
let after: TestServer;
let recovered: Database;
let replayed: Replayed;
let round: Id;
let anonymousRound: Id;
let revealedRound: Id;
let whileHeld: ReadonlyMap<string, readonly string[]>;
let revealedBefore: unknown;
let revealedAfter: unknown;
let notes: { readonly early: Id; readonly late: Id; readonly gone: Id };
let noted: RecoveryRecord[];

/** As if every countdown had ended now. Waits for the given rounds. */
async function reveal(database: Database, awaited: readonly Id[]): Promise<void> {
  await sql`
    update round set starts_at = starts_at - interval '1 minute', remaining_ms = null,
      ends_at = now() - interval '6 seconds'
    where shown_at is null
  `.execute(database);
  await vi.waitUntil(
    async () => {
      const { rows } = await sql`
        select from round where id = any(${awaited}::uuid[]) and shown_at is not null
      `.execute(database);
      return rows.length === awaited.length;
    },
    { timeout: 30_000, interval: 50 },
  );
}

async function storedRound(id: Id): Promise<unknown> {
  const { rows } = await sql`select * from round where id = ${id}`.execute(recovered);
  return rows[0];
}

/** On a board of its own, with one note if there is a text. */
async function roundWith(
  client: Client,
  text: string | null,
  settings: Partial<RoundSettings> = {},
): Promise<Id> {
  const board = await client.createBoard();
  const { id } = await startRound(client, board, settings);
  if (text === null) return id;
  const writer = await LiveConnection.join(client, board);
  await save(writer, hiddenNote(id, { content: richText(text) }));
  writer.socket.terminate();
  return id;
}

/** Looks at the notes first, because afterwards all of them are on their boards. */
async function releaseHeld(): Promise<void> {
  whileHeld = new Map([
    [kept, await tablesWith(recovered, kept)],
    [changed, await tablesWith(recovered, changed)],
    [nameless, await tablesWith(recovered, nameless)],
  ]);
  await sql`
    update round set claimed_until = null, attempts = 0 where shown_at is null
  `.execute(recovered);
  await reveal(recovered, [round, anonymousRound]);
}

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'zukumi-recovery-rounds-'));
  before = await startServer();
  const aylin = await before.signIn('aylin');
  revealedRound = await roundWith(aylin, revealed);
  await reveal(before.database, [revealedRound]);
  const board = await aylin.createBoard();
  ({ id: round } = await startRound(aylin, board));
  const writer = await LiveConnection.join(aylin, board);
  const noteWith = (text: string, x: number) =>
    hiddenNote(round, { content: richText(text), place: { x, y: 0 } });
  const [gone, early, late, edited] = [
    noteWith(withdrawn, 300),
    noteWith(backBefore, 600),
    noteWith(backAfter, 900),
    noteWith(changed, 1_200),
  ];
  notes = { early: early.id, late: late.id, gone: gone.id };
  for (const note of [noteWith(kept, 0), gone, early, late, edited]) await save(writer, note);
  await save(writer, { ...early, version: 2, content: null });
  await save(writer, { ...early, version: 3 });
  anonymousRound = await roundWith(aylin, nameless, {
    names: 'anonymous',
    others: 'count',
    look: { format: 'normal', scale: 1, color: 'mint' },
  });
  // The last one, so that all others would be revealed before it.
  const emptyRound = await roundWith(aylin, null);

  const dumped = dump(before.databaseUrl);
  await save(writer, { ...late, version: 2, content: null });
  await save(writer, { ...late, version: 3 });
  await save(writer, { ...gone, version: 2, content: null });
  await save(writer, { ...gone, version: 3 });
  await save(writer, { ...gone, version: 4, content: null });
  await save(writer, { ...edited, version: 2, content: richText('Cloudberry') });
  await reveal(before.database, [round, anonymousRound, emptyRound]);
  await moveRecords(before.database, directory, new Date());
  writer.socket.terminate();

  const databaseUrl = await createDatabase();
  load(databaseUrl, dumped);
  recovered = connect(databaseUrl);
  const { records } = await readRecords(directory, new Date(0));
  noted = records.filter(({ source }) => source === 'hidden_note');
  revealedBefore = await storedRound(revealedRound);
  replayed = await replayRecords(recovered, records);
  revealedAfter = await storedRound(revealedRound);
  after = await startServer({ databaseUrl });
  await reveal(recovered, [emptyRound]);
  await releaseHeld();
}, 180_000);

afterAll(async () => {
  await Promise.all([before.close(), after.close(), recovered.destroy()]);
  await rm(directory, { recursive: true });
});

it('with a hidden note deleted after the backup should not show it with the reveal', async () => {
  expect(await tablesWith(recovered, withdrawn)).toEqual([]);
});

it.each([
  ['nobody has touched', kept],
  ['somebody has changed', changed],
  ['belongs to a round without names', nameless],
])('with a hidden note that %s should wait for a decision', (_case, text) => {
  expect(whileHeld.get(text)).toEqual(['hidden_note']);
});

it('with open rounds should report those with notes and no others', () => {
  expect(replayed.failures.map(({ source, key, reason }) => [source, key['id'], reason])).toEqual(
    expect.arrayContaining([
      ['round', round, 'held_back'],
      ['round', anonymousRound, 'held_back'],
    ]),
  );
  expect(replayed.failures).toHaveLength(2);
});

it('with a round revealed before the backup should leave it as it is', async () => {
  expect(revealedBefore).toBeDefined();
  expect(revealedAfter).toEqual(revealedBefore);
  expect(await tablesWith(recovered, revealed)).toContain('board_entry');
});

it.each([
  ['nobody has deleted', kept],
  ['somebody has brought back before the backup', backBefore],
  ['somebody has brought back after the backup', backAfter],
])(
  'with a hidden note that %s should show it once somebody has released the round',
  async (_case, text) => {
    expect(await tablesWith(recovered, text)).toContain('board_entry');
  },
);

it('with the list should name only the round, the note, its version and whether it is deleted', () => {
  const entry = (id: Id, version: number, isWithdrawn: boolean) => ({
    key: { round_id: round, id },
    change: { version, withdrawn: isWithdrawn },
  });

  expect(noted.map(({ key, change }) => ({ key, change }))).toEqual([
    entry(notes.early, 2, true),
    entry(notes.early, 3, false),
    entry(notes.late, 2, true),
    entry(notes.late, 3, false),
    entry(notes.gone, 2, true),
    entry(notes.gone, 3, false),
    entry(notes.gone, 4, true),
  ]);
});

it('with the list should keep no time of a note, only the end of the day', () => {
  const times = noted.map(({ at }) => at.slice(at.indexOf('T')));

  expect(new Set(times)).toEqual(new Set(['T00:00:00.000000Z']));
});
