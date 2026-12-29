import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { moveRecords, readRecords, type RecoveryRecord } from '../src/recovery/recovery-list.ts';
import { replayRecords, type Replayed } from '../src/recovery/replay.ts';
import { createDatabase } from './database.ts';
import { richText } from './support/changes.ts';
import { dump, load } from './support/dumps.ts';
import { tablesWith } from './support/keeper.ts';
import { LiveConnection } from './support/live.ts';
import { hiddenNote, save, startRound } from './support/rounds.ts';
import { startServer, type TestServer } from './support/server.ts';

const kept = 'Quince jelly for everybody';
const withdrawn = 'Rhubarb that nobody should see';
const backBefore = 'Medlar back before the backup';
const backAfter = 'Damson back after the backup';
let directory: string;
let before: TestServer;
let after: TestServer;
let recovered: Database;
let replayed: Replayed;
let round: Id;
let notes: { readonly early: Id; readonly late: Id; readonly gone: Id };
let noted: RecoveryRecord[];

/** As if the countdown had ended now. */
async function reveal(database: Database): Promise<void> {
  await sql`
    update round set starts_at = now() - interval '1 minute', ends_at = now() - interval '6 seconds'
    where id = ${round}
  `.execute(database);
  await vi.waitUntil(
    async () => {
      const { rows } = await sql`
        select from round where id = ${round} and shown_at is not null
      `.execute(database);
      return rows.length === 1;
    },
    { timeout: 30_000, interval: 50 },
  );
}

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'zukumi-recovery-rounds-'));
  before = await startServer();
  const aylin = await before.signIn('aylin');
  const board = await aylin.createBoard();
  ({ id: round } = await startRound(aylin, board));
  const writer = await LiveConnection.join(aylin, board);
  const noteWith = (text: string, x: number) =>
    hiddenNote(round, { content: richText(text), place: { x, y: 0 } });
  const [gone, early, late] = [
    noteWith(withdrawn, 300),
    noteWith(backBefore, 600),
    noteWith(backAfter, 900),
  ];
  notes = { early: early.id, late: late.id, gone: gone.id };
  for (const note of [noteWith(kept, 0), gone, early, late]) await save(writer, note);
  await save(writer, { ...early, version: 2, content: null });
  await save(writer, { ...early, version: 3 });

  const dumped = dump(before.databaseUrl);
  await save(writer, { ...late, version: 2, content: null });
  await save(writer, { ...late, version: 3 });
  await save(writer, { ...gone, version: 2, content: null });
  await save(writer, { ...gone, version: 3 });
  await save(writer, { ...gone, version: 4, content: null });
  await reveal(before.database);
  await moveRecords(before.database, directory, new Date());
  writer.socket.terminate();

  const databaseUrl = await createDatabase();
  load(databaseUrl, dumped);
  recovered = connect(databaseUrl);
  const { records } = await readRecords(directory, new Date(0));
  noted = records.filter(({ source }) => source === 'hidden_note');
  replayed = await replayRecords(recovered, records);
  after = await startServer({ databaseUrl });
  await reveal(recovered);
}, 120_000);

afterAll(async () => {
  await Promise.all([before.close(), after.close(), recovered.destroy()]);
  await rm(directory, { recursive: true });
});

it('with a hidden note deleted after the backup should not show it with the reveal', async () => {
  expect(replayed.failures).toEqual([]);
  expect(await tablesWith(recovered, withdrawn)).toEqual([]);
});

it.each([
  ['nobody has deleted', kept],
  ['somebody has brought back before the backup', backBefore],
  ['somebody has brought back after the backup', backAfter],
])('with a hidden note that %s should show it with the reveal', async (_case, text) => {
  expect(await tablesWith(recovered, text)).toContain('board_entry');
});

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
