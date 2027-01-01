import { randomUUID } from 'node:crypto';
import { kinds, orderBetween, type Id, type Operation, type SentOperation } from '@zukumi/model';
import { searchResultsSchema, type SearchResults } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Database } from '../src/database/database.ts';
import { Documents } from '../src/document/documents.ts';
import { newNote, newText } from '../test/support/changes.ts';
import type { Client } from '../test/support/client.ts';
import { accountOf, startServer, type TestServer } from '../test/support/server.ts';
import { saying, startThread } from '../test/support/talk.ts';
import { sent, WrittenTable } from './support/tables.ts';

const word = 'trundelpfiff';
/** As many as the search shows for each board. */
const shownPerBoard = 5;
/** Until everybody may see again what somebody has shown. */
const showingDelayMs = 1_000;
let server: TestServer;
/** Owns the board. */
let mira: Client;
/** Moderates and hides the frame. */
let jonas: Client;
/** May only view. */
let emil: Client;

beforeEach(async () => {
  server = await startServer();
  [mira, jonas, emil] = await Promise.all([
    server.signIn('mira'),
    server.signIn('jonas'),
    server.signIn('emil'),
  ]);
});

afterEach(async () => {
  await server.close();
});

interface Counts {
  readonly hidden: number;
  readonly visible: number;
  /** Notes if nothing is said. */
  readonly hiddenKind?: 'note' | 'table';
}

interface Written {
  readonly id: Id;
  readonly operations: readonly SentOperation[];
}

function writtenIn(frame: Id, kind: 'note' | 'table'): Written {
  if (kind === 'table') {
    const table = new WrittenTable(2, 2, word);
    const place = { x: 0, y: 0, order: orderBetween(null, null), parent: frame };
    return { id: table.id, operations: table.create(place) };
  }
  const id = randomUUID();
  return { id, operations: [newNote(id, { parent: frame }), newText(id, word)] };
}

interface Prepared {
  readonly board: Id;
  readonly frame: Id;
}

async function takeSnapshot(board: Id): Promise<void> {
  const { copy } = await server.app.get(Documents).follow(board, () => undefined);
  await copy.saveSnapshot();
}

/** The word is in every object and in a comment about each hidden one. */
async function prepare({ hidden, visible, hiddenKind = 'note' }: Counts): Promise<Prepared> {
  const board = await mira.createBoard('Garden party');
  await mira.share(board, accountOf('jonas'), 'edit');
  await mira.share(board, accountOf('emil'), 'view');
  const frame = randomUUID();
  const place = { x: 0, y: 0, width: 2_000, height: 1_000, order: 'V00000' };
  const newFrame: Operation = {
    op: 'create',
    object: frame,
    kind: 'frame',
    props: { ...kinds.frame.defaults(), ...place },
  };
  const inside = Array.from({ length: hidden }, () => writtenIn(frame, hiddenKind));
  const outside = Array.from({ length: visible }, () => randomUUID());
  // Stays on the board, because leaving it would take a snapshot.
  const { copy } = await server.app.get(Documents).follow(board, () => undefined);
  const results = await copy.submit(accountOf('mira'), [
    sent([
      newFrame,
      ...inside.flatMap(({ operations }) => operations),
      ...outside.flatMap((note) => [newNote(note, { y: 5_000 }), newText(note, word)]),
    ]),
  ]);
  if (results.some(({ status }) => status !== 'accepted')) throw new Error('A change was refused');
  for (const { id: object } of inside) {
    await startThread(mira, board, saying(word), { type: 'object', object });
  }
  await takeSnapshot(board);
  return { board, frame };
}

async function ask({ board, frame }: Prepared, action: 'hide' | 'show'): Promise<void> {
  const path = `/api/boards/${board}/frames/${frame}/${action}`;
  const { status } = await jonas.request('POST', path);
  if (status !== 204) throw new Error(`The server refused to ${action} the contents`);
}

function hasOutdated(database: Database, board: Id): Promise<boolean> {
  return database
    .selectFrom('board_text_outdated')
    .select('object_id')
    .where('board_id', '=', board)
    .execute()
    .then((rows) => rows.length > 0);
}

type Look = () => Promise<SearchResults[]>;

/** Keeps the server from taking the snapshot that belongs to the change. */
async function lookBeforeSnapshot(prepared: Prepared, look: Look): Promise<SearchResults[]> {
  const { board } = prepared;
  const { hiding, seen } = await server.database.transaction().execute(async (lock) => {
    await lock
      .selectFrom('board_snapshot')
      .select('seq')
      .where('board_id', '=', board)
      .forUpdate()
      .executeTakeFirstOrThrow();
    const answer = ask(prepared, 'hide');
    await vi.waitUntil(() => hasOutdated(server.database, board), 10_000);
    return { hiding: { answer }, seen: await look() };
  });
  await hiding.answer;
  return seen;
}

async function lookAfterSnapshot(prepared: Prepared, look: Look): Promise<SearchResults[]> {
  await ask(prepared, 'hide');
  if (await hasOutdated(server.database, prepared.board)) throw new Error('There is no snapshot');
  return look();
}

const moments = [
  ['right after hiding', lookBeforeSnapshot],
  ['after the next snapshot', lookAfterSnapshot],
] as const;

function search(client: Client): Promise<SearchResults> {
  return client.get(`/api/search?text=${word}`, searchResultsSchema);
}

/** Those who may see the contents only find them on the board itself. */
function searchAsEverybody(): Promise<SearchResults[]> {
  return Promise.all([mira, jonas, emil].map(search));
}

function hitsIn(results: readonly SearchResults[]) {
  return results.map(({ boards }) =>
    boards.map(({ hits, hasMoreHits }) => ({
      hits: hits.map(({ type, text }) => ({ type, text })),
      hasMoreHits,
    })),
  );
}

it.each(moments)(
  'WRK-13 AK2: with a word only in hidden contents and a comment about them, searched %s, should not find the board',
  async (_moment, lookAt) => {
    const prepared = await prepare({ hidden: 1, visible: 0 });
    const before = await search(emil);

    const results = await lookAt(prepared, searchAsEverybody);

    expect(hitsIn([before])[0]?.[0]?.hits).toHaveLength(2);
    expect(hitsIn(results)).toEqual([[], [], []]);
  },
);

it.each(
  moments.flatMap(([moment, lookAt]) => [1, 12].map((hidden) => [moment, hidden, lookAt] as const)),
)(
  'WRK-13 AK2: with visible notes that fill the list, searched %s, should not tell about %i hidden ones',
  async (_moment, hidden, lookAt) => {
    const prepared = await prepare({ hidden, visible: shownPerBoard });
    const visible = Array.from({ length: shownPerBoard }, () => ({ type: 'object', text: word }));

    const results = await lookAt(prepared, searchAsEverybody);

    const answer = [{ hits: visible, hasMoreHits: false }];
    expect(hitsIn(results)).toEqual([answer, answer, answer]);
  },
);

it.each(moments)(
  'WRK-13 AK2: with the word only in the cells of a hidden table, searched %s, should not find the board',
  async (_moment, lookAt) => {
    const prepared = await prepare({ hidden: 1, visible: 0, hiddenKind: 'table' });
    const before = await search(emil);

    const results = await lookAt(prepared, searchAsEverybody);

    expect(hitsIn([before])[0]?.[0]?.hits).toHaveLength(2);
    expect(hitsIn(results)).toEqual([[], [], []]);
  },
);

it.each(moments)(
  'WRK-13 AK2: with visible notes that fill the list, searched %s, should not tell about hidden tables',
  async (_moment, lookAt) => {
    const prepared = await prepare({ hidden: 6, visible: shownPerBoard, hiddenKind: 'table' });
    const visible = Array.from({ length: shownPerBoard }, () => ({ type: 'object', text: word }));

    const results = await lookAt(prepared, searchAsEverybody);

    const answer = [{ hits: visible, hasMoreHits: false }];
    expect(hitsIn(results)).toEqual([answer, answer, answer]);
  },
);

it('WRK-13 AK5: with the contents shown again should find them and the comments about them', async () => {
  const prepared = await prepare({ hidden: 1, visible: 0 });
  await ask(prepared, 'hide');
  await ask(prepared, 'show');
  const early = await search(emil);
  server.advanceTime(showingDelayMs);

  await takeSnapshot(prepared.board);

  const [answer] = hitsIn([await search(emil)]);
  expect(early.boards).toEqual([]);
  expect(answer?.[0]?.hits.map(({ type }) => type).toSorted()).toEqual(['comment', 'object']);
});
