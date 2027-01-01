import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { plainText, type Id } from '@zukumi/model';
import type { RoundSettings } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { loadBoard } from '../src/document/document-store.ts';
import { moveRecords, readRecords } from '../src/recovery/recovery-list.ts';
import { replayRecords, type Replayed } from '../src/recovery/replay.ts';
import { createDatabase } from './database.ts';
import { richText, textOf } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { dump, load } from './support/dumps.ts';
import { tablesWith } from './support/keeper.ts';
import { LiveConnection } from './support/live.ts';
import { hiddenNote, save, startRound } from './support/rounds.ts';
import { startServer, type TestServer } from './support/server.ts';

const anonymous: Partial<RoundSettings> = {
  names: 'anonymous',
  others: 'count',
  look: { format: 'normal', scale: 1, color: 'mint' },
};
/** The one without notes comes last, so that the held ones would be revealed before it. */
const kinds = {
  discarded: anonymous,
  released: anonymous,
  untouched: anonymous,
  withheld: { names: 'withheld' },
  shown: { names: 'shown' },
  emptied: { names: 'shown' },
} satisfies Record<string, Partial<RoundSettings>>;
type Kind = keyof typeof kinds;

let directory: string;
let before: TestServer;
let after: TestServer;
let recovered: Database;
let replayed: Replayed;
const rounds = new Map<Kind, { readonly board: Id; readonly round: Id }>();

const keptIn = (kind: Kind) => `Quince of ${kind}`;
const erasedIn = (kind: Kind) => `Rhubarb of ${kind}`;
const placeOf = (kind: Kind) => {
  const place = rounds.get(kind);
  if (place === undefined) throw new Error('There is no such round');
  return place;
};

async function prepare(client: Client, kind: Kind): Promise<void> {
  const board = await client.createBoard();
  const { id: round } = await startRound(client, board, kinds[kind]);
  rounds.set(kind, { board, round });
  const writer = await LiveConnection.join(client, board);
  if (kind !== 'emptied') {
    await save(writer, hiddenNote(round, { content: richText(keptIn(kind)) }));
  }
  const place = { x: 400, y: 100 };
  await save(writer, hiddenNote(round, { content: richText(erasedIn(kind)), place }));
  writer.socket.terminate();
}

/** As if the countdowns had ended now. Waits for the given rounds. */
async function reveal(database: Database, awaited: readonly Kind[]): Promise<void> {
  await sql`
    update round set starts_at = starts_at - interval '1 minute', remaining_ms = null,
      ends_at = now() - interval '7 seconds'
    where shown_at is null
  `.execute(database);
  const ids = awaited.map((kind) => placeOf(kind).round);
  await vi.waitUntil(
    async () => {
      const { rows } = await sql`
        select from round where id = any(${ids}::uuid[]) and shown_at is not null
      `.execute(database);
      return rows.length === ids.length;
    },
    { timeout: 30_000, interval: 50 },
  );
}

/** As the server orders it for something deleted for good. */
async function eraseRevealed(kind: Kind): Promise<void> {
  const { board } = placeOf(kind);
  const loaded = await loadBoard(before.database, board);
  const objects = [...(loaded?.state.objects.values() ?? [])]
    .filter((object) => plainText(textOf(object).content) === erasedIn(kind))
    .map(({ id }) => id);
  expect(objects).toHaveLength(1);
  await sql`
    insert into deletion_order (id, kind, target, board_id, objects, ordered_at)
    values (${randomUUID()}, 'objects', ${board}, ${board}, ${objects}::uuid[], now())
  `.execute(before.database);
}

const held: readonly Kind[] = ['discarded', 'released', 'untouched', 'withheld', 'shown'];
const all: readonly Kind[] = [...held, 'emptied'];
const heldBack = () =>
  held.map((kind) => {
    const { board, round } = placeOf(kind);
    return { source: 'round', key: { id: round, board_id: board }, reason: 'held_back' };
  });

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'zukumi-recovery-erased-'));
  before = await startServer();
  const aylin = await before.signIn('aylin');
  for (const kind of all) await prepare(aylin, kind);
  const dumped = dump(before.databaseUrl);
  await reveal(before.database, all);
  for (const kind of all) if (kind !== 'untouched') await eraseRevealed(kind);
  await moveRecords(before.database, directory, new Date());

  const databaseUrl = await createDatabase();
  load(databaseUrl, dumped);
  recovered = connect(databaseUrl);
  const { records } = await readRecords(directory, new Date(0));
  replayed = await replayRecords(recovered, records);
  after = await startServer({ databaseUrl });
  await reveal(recovered, ['emptied']);
}, 180_000);

afterAll(async () => {
  await Promise.all([before.close(), after.close(), recovered.destroy()]);
  await rm(directory, { recursive: true });
});

it.each(['shown', 'withheld'] as const)(
  'with a note of a round with names %s erased after the reveal should keep only the others',
  async (kind) => {
    expect(await tablesWith(recovered, erasedIn(kind))).toEqual([]);
    expect(await tablesWith(recovered, keptIn(kind))).toEqual(['hidden_note']);
  },
);

it('with notes left in an open round should report the round and hold it back', async () => {
  expect(replayed.failures).toHaveLength(held.length);
  expect(replayed.failures).toEqual(expect.arrayContaining(heldBack()));
  for (const kind of held) {
    expect(await tablesWith(recovered, keptIn(kind))).toEqual(['hidden_note']);
  }
  // Nothing tells which note of a round without names it was.
  for (const kind of ['discarded', 'released'] as const) {
    expect(await tablesWith(recovered, erasedIn(kind))).toEqual(['hidden_note']);
  }
});

it('with a backup of rounds held back should report them again after the next recovery', async () => {
  const { failures } = await replayRecords(recovered, []);

  expect(failures).toHaveLength(held.length);
  expect(failures).toEqual(expect.arrayContaining(heldBack()));
});

it('with a held round discarded or released as the guide says should end it that way', async () => {
  const [discarded, released] = [placeOf('discarded').round, placeOf('released').round];

  await sql`
    update hidden_note set content = null, version = version + 1
    where round_id = ${discarded} and content is not null
  `.execute(recovered);
  await sql`
    update round set claimed_until = null, attempts = 0, remaining_ms = null, ends_at = now()
    where id in (${discarded}, ${released}) and shown_at is null
  `.execute(recovered);
  await reveal(recovered, ['discarded', 'released']);

  expect(await tablesWith(recovered, keptIn('discarded'))).toEqual([]);
  expect(await tablesWith(recovered, erasedIn('discarded'))).toEqual([]);
  expect(await tablesWith(recovered, keptIn('released'))).toContain('board_entry');
});
