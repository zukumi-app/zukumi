import { randomUUID } from 'node:crypto';
import {
  acceptedResult,
  emptyTextField,
  kinds,
  orderBetween,
  searchResultsSchema,
  type Entry,
  type Id,
  type Operation,
  type SearchResults,
  type Transaction,
} from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createClock } from '../src/clock.ts';
import {
  saveChanges,
  saveSnapshot,
  type SavedTransaction,
} from '../src/document/document-store.ts';
import { Documents } from '../src/document/documents.ts';
import { indexMissing } from '../src/search/index-boards.ts';
import { newNote, newText, richText, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';
import { firstComment, pathOf, reply, saying, somewhere, startThread } from './support/talk.ts';

let server: TestServer;
/** Owner of the organization. */
let mira: Client;
let aylin: Client;
let emil: Client;
/** Guest of the organization. */
let lotte: Client;

beforeEach(async () => {
  server = await startServer();
  [mira, aylin, emil, lotte] = await Promise.all([
    server.signIn('mira'),
    server.signIn('aylin'),
    server.signIn('emil'),
    server.signIn('lotte'),
  ]);
});

afterEach(async () => {
  vi.useRealTimers();
  await server.close();
});

function search(client: Client, text: string, cursor?: string): Promise<SearchResults> {
  const query = new URLSearchParams({ text, ...(cursor !== undefined && { cursor }) });
  return client.get(`/api/search?${query.toString()}`, searchResultsSchema);
}

/** Texts that were found, by the name of the board. */
async function found(client: Client, text: string): Promise<Record<string, string[]>> {
  const { boards } = await search(client, text);
  return Object.fromEntries(
    boards.map(({ board, hits }) => [board.name, hits.map((hit) => hit.text).toSorted()]),
  );
}

/** Saves the transactions together. Stays on the board, because leaving it would take a snapshot. */
async function change(board: Id, ...transactions: Transaction[]): Promise<void> {
  const { copy } = await server.app.get(Documents).follow(board, () => undefined);
  const results = await copy.submit(accountOf('aylin'), transactions);
  if (results.some(({ status }) => status !== 'accepted')) throw new Error('A change was refused');
}

/** The search finds changes with it. An instance does it by itself. */
async function takeSnapshot(board: Id): Promise<void> {
  const { copy } = await server.app.get(Documents).follow(board, () => undefined);
  await copy.saveSnapshot();
}

async function writeNote(board: Id, text: string): Promise<Id> {
  const note = randomUUID();
  await change(board, transaction(newNote(note), newText(note, text)));
  await takeSnapshot(board);
  return note;
}

const commentOn = (note: Id, text: string, board: Id) =>
  startThread(aylin, board, saying(text), { type: 'object', object: note });

const deletionOf = (object: Id): Transaction => transaction({ op: 'delete', object });
const restorationOf = (object: Id): Transaction => transaction({ op: 'restore', object });

it('SVE-02 AK1: with text on several boards should find it, grouped by board', async () => {
  const [spring, autumn] = [await aylin.createBoard('Spring'), await aylin.createBoard('Autumn')];
  const note = await writeNote(spring, 'Rent a tent');
  await writeNote(autumn, 'Tents are wet');
  await writeNote(autumn, 'Nothing to see');

  const { boards } = await search(aylin, 'tent');

  expect(boards.map(({ board }) => board.name).toSorted()).toEqual(['Autumn', 'Spring']);
  expect(boards.find(({ board }) => board.id === spring)?.hits).toEqual([
    { type: 'object', target: note, text: 'Rent a tent' },
  ]);
});

it.each([
  ['STRASSE', 'Hauptstraße 5'],
  ['uberblick', 'Überblick'],
  ['100%', 'Zu 100% fertig'],
  ['a_b', 'Ordner a_b'],
])('SPR-05 AK3: with %s should find "%s"', async (text, content) => {
  const board = await aylin.createBoard('Plans');
  await writeNote(board, content);
  await writeNote(board, 'Zu 100 Leuten, Ordner aXb');

  expect(await found(aylin, text)).toEqual({ Plans: [content] });
});

it('SVE-02 AK1: with the name of a board, a team and a project should find all of them', async () => {
  const { body } = await aylin.request('POST', '/api/teams', {
    body: { name: 'Garden club', color: 'ocean', sign: 'leaf' },
  });
  const team = (body as { id: Id }).id;
  await aylin.request('POST', `/api/teams/${team}/projects`, { body: { name: 'Garden 2027' } });
  await aylin.createBoard('Our garden');

  const { boards, teams, projects } = await search(aylin, 'garden');

  expect(boards.map(({ hits }) => hits)).toEqual([
    [{ type: 'name', target: null, text: 'Our garden' }],
  ]);
  expect(teams.map(({ name }) => name)).toEqual(['Garden club']);
  expect(projects).toMatchObject([{ name: 'Garden 2027', team: { id: team } }]);
});

it('with a board renamed should find only the new name', async () => {
  const board = await aylin.createBoard('Old name');
  await aylin.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': '"1"' },
    body: { name: 'New title' },
  });

  expect([await found(aylin, 'old name'), await found(aylin, 'new title')]).toEqual([
    {},
    { 'New title': ['New title'] },
  ]);
});

it('SVE-02: with more texts than are shown should say so, but not because of hidden ones', async () => {
  const [many, few] = [await aylin.createBoard('Many'), await aylin.createBoard('Few')];
  for (let count = 0; count < 6; count += 1) await writeNote(many, 'Surprise');
  const notes = [];
  for (let count = 0; count < 6; count += 1) notes.push(await writeNote(few, 'Surprise'));
  await change(few, ...notes.slice(0, 1).map(deletionOf));

  const { boards } = await search(aylin, 'surprise');

  const shown = boards.map(({ board, hits, hasMoreHits }) => [
    board.name,
    hits.length,
    hasMoreHits,
  ]);
  expect(shown.toSorted()).toEqual([
    ['Few', 5, false],
    ['Many', 5, true],
  ]);
});

it('with less than three characters should only look at names', async () => {
  const board = await aylin.createBoard('Xy');
  await writeNote(board, 'xy in a note');

  expect(await found(aylin, 'xy')).toEqual({ Xy: ['Xy'] });
});

it('with a long text should only show the part around the match', async () => {
  const board = await aylin.createBoard('Plans');
  await writeNote(board, `${'before '.repeat(60)}needle${' behind'.repeat(60)}`);

  const [text = ''] = (await found(aylin, 'needle')).Plans ?? [];

  expect(text).toMatch(/^….*needle.*…$/);
  expect(text.length).toBeLessThan(150);
});

// What nobody may find

it('SVE-02 AK1: with a board of somebody else should find nothing on it', async () => {
  const board = await aylin.createBoard('Secret plans');
  await writeNote(board, 'Surprise party');

  expect([await found(emil, 'surprise'), await found(emil, 'secret plans')]).toEqual([{}, {}]);
});

it('SVE-02 AK1: with teams and projects of others should find neither, not even for the administration', async () => {
  const { body } = await aylin.request('POST', '/api/teams', {
    body: { name: 'Garden club', color: 'ocean', sign: 'leaf' },
  });
  const team = (body as { id: Id }).id;
  await aylin.request('POST', `/api/teams/${team}/projects`, { body: { name: 'Garden 2027' } });

  const results = await Promise.all([aylin, emil, mira].map((client) => search(client, 'garden')));

  expect(results.map(({ teams, projects }) => [teams.length, projects.length])).toEqual([
    [1, 1],
    [0, 0],
    [0, 0],
  ]);
});

it('SVE-02 AK1: with a guest of the organization should find the own team, but not its projects', async () => {
  const { body } = await aylin.request('POST', '/api/teams', {
    body: { name: 'Garden club', color: 'ocean', sign: 'leaf' },
  });
  const team = (body as { id: Id }).id;
  await aylin.request('POST', `/api/teams/${team}/projects`, { body: { name: 'Garden 2027' } });
  await aylin.request('PUT', `/api/teams/${team}/members/${accountOf('lotte')}`, {
    body: { role: 'guest' },
  });

  const { teams, projects } = await search(lotte, 'garden');

  expect(teams.map(({ name }) => name)).toEqual(['Garden club']);
  expect(projects).toEqual([]);
});

it('SVE-02 AK1: with the right withdrawn should find nothing any more', async () => {
  const board = await aylin.createBoard('Plans');
  await writeNote(board, 'Surprise party');
  await aylin.share(board, accountOf('emil'), 'view');
  const before = await found(emil, 'surprise');

  await aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('emil')}`);

  expect([before, await found(emil, 'surprise')]).toEqual([{ Plans: ['Surprise party'] }, {}]);
});

it('ZUG-10 AK5: with a board that needs a reason should find it only after the reason', async () => {
  const { body } = await aylin.request('POST', '/api/teams', {
    body: { name: 'Club', color: 'ocean', sign: 'leaf' },
  });
  const created = await aylin.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: {
      name: 'Plans',
      language: 'en',
      place: { type: 'team', team: (body as { id: Id }).id, project: null },
    },
  });
  const board = (created.body as { id: Id }).id;
  await writeNote(board, 'Surprise party');
  const before = await found(mira, 'surprise');

  await mira.request('POST', `/api/boards/${board}/reason`, { body: { reason: 'security' } });

  expect([before, await found(mira, 'surprise')]).toEqual([{}, { Plans: ['Surprise party'] }]);
});

it('with a board in the trash should not find it until it comes back', async () => {
  const board = await aylin.createBoard('Plans');
  await writeNote(board, 'Surprise party');
  await aylin.request('POST', `/api/boards/${board}/trash`);
  const during = await found(aylin, 'surprise');

  await aylin.request('DELETE', `/api/boards/${board}/trash`);

  expect([during, await found(aylin, 'surprise')]).toEqual([{}, { Plans: ['Surprise party'] }]);
});

it('with a note deleted should not find it from that moment on, without a new snapshot', async () => {
  const board = await aylin.createBoard('Plans');
  const note = await writeNote(board, 'Surprise party');
  const before = await found(aylin, 'surprise');

  await change(board, deletionOf(note));

  expect([before, await found(aylin, 'surprise')]).toEqual([{ Plans: ['Surprise party'] }, {}]);
});

it('with an older snapshot written after a deletion should not bring the text back', async () => {
  const board = await aylin.createBoard('Plans');
  const note = randomUUID();
  await change(board, transaction(newNote(note), newText(note, 'Surprise party')));
  const { objects, ...older } = await server.app.get(Documents).open(board);
  await change(board, deletionOf(note));
  const state = { ...older, objects: new Map(objects.map((object) => [object.id, object])) };

  await saveSnapshot(server.database, board, state, new Date());

  expect(await found(aylin, 'surprise')).toEqual({});
});

// What comes back or stays

it.each<[string, (board: Id, note: Id) => Promise<void>]>([
  ['at once', (board, note) => change(board, deletionOf(note), restorationOf(note))],
  [
    'before the next snapshot',
    async (board, note) => {
      await change(board, deletionOf(note));
      await change(board, restorationOf(note));
    },
  ],
  [
    'after a snapshot',
    async (board, note) => {
      await change(board, deletionOf(note));
      await takeSnapshot(board);
      await change(board, restorationOf(note));
    },
  ],
])(
  'SVE-02 AK1: with a deletion undone %s should find the note and its comment again',
  async (_case, deleteAndUndo) => {
    const board = await aylin.createBoard('Plans');
    const note = await writeNote(board, 'Surprise party');
    await commentOn(note, 'Surprise!', board);
    const before = await found(aylin, 'surprise');

    await deleteAndUndo(board, note);

    await takeSnapshot(board);
    expect(before).toEqual({ Plans: ['Surprise party', 'Surprise!'].toSorted() });
    expect(await found(aylin, 'surprise')).toEqual(before);
  },
);

it('SVE-02 AK1: with a row removed from a table should still find the others, whatever follows', async () => {
  const board = await aylin.createBoard('Plans');
  const [table, column, kept, removed] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const row = (rank: string) => ({ rank, height: 48 });
  const props = {
    ...kinds.table.defaults(),
    ...{ x: 0, y: 0, order: orderBetween(null, null) },
    [`columns/${column}`]: { rank: 'V00000', width: 160 },
    [`rows/${kept}`]: row('V00000'),
    [`rows/${removed}`]: row('W00000'),
  };
  const field = emptyTextField(table);
  const typed = (inRow: Id, text: string): Operation => ({
    op: 'text',
    object: table,
    field: `cell/${inRow}/${column}`,
    generation: field.generation,
    update: textUpdateFrom(richText(text), field),
  });
  await change(
    board,
    transaction({ op: 'create', object: table, kind: 'table', props }),
    transaction(typed(kept, 'Party tent'), typed(removed, 'Party hats')),
  );
  await takeSnapshot(board);
  const before = await search(aylin, 'party hats');

  await change(
    board,
    transaction({ op: 'set', object: table, props: { [`rows/${removed}`]: null } }),
    transaction(newNote(randomUUID())),
  );

  await takeSnapshot(board);
  expect(before.boards).toHaveLength(1);
  expect((await search(aylin, 'party hats')).boards).toEqual([]);
  expect(await found(aylin, 'party')).toEqual({ Plans: ['Party tent'] });
});

it('SVE-02 AK4: with somebody still on the board should find a new note within a minute', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const own = await startServer({ databaseUrl: server.databaseUrl });
  const board = await aylin.createBoard('Plans');
  const { copy } = await own.app.get(Documents).follow(board, () => undefined);
  const note = randomUUID();
  await copy.submit(accountOf('aylin'), [transaction(newNote(note), newText(note, 'Surprise'))]);
  const before = await found(aylin, 'surprise');

  own.advanceTime(50_000);
  vi.advanceTimersByTime(10_000);

  await expect.poll(() => found(aylin, 'surprise')).toEqual({ Plans: ['Surprise'] });
  await own.close();
  expect(before).toEqual({});
});

// Comments

it('SVE-02 AK1: with comments at a place and about a note should find them at once', async () => {
  const board = await aylin.createBoard('Plans');
  const note = await writeNote(board, '');
  const thread = await commentOn(note, 'Surprise for Mira', board);

  await reply(aylin, board, thread.id, saying('No surprise, please'));
  await startThread(aylin, board, saying('Surprise here'), somewhere);

  expect(await found(aylin, 'surprise')).toEqual({
    Plans: ['No surprise, please', 'Surprise for Mira', 'Surprise here'],
  });
});

it('SVE-02 AK1: with a comment changed should find only what it says now', async () => {
  const board = await aylin.createBoard('Plans');
  const thread = await startThread(aylin, board, saying('Surprise party'));

  await aylin.request('PATCH', pathOf(board, thread, firstComment(thread)), {
    body: { body: saying('Garden party') },
  });

  expect([await found(aylin, 'surprise'), await found(aylin, 'garden')]).toEqual([
    {},
    { Plans: ['Garden party'] },
  ]);
});

it('SVE-02 AK1: with a comment deleted should find it only after it has been brought back', async () => {
  const board = await aylin.createBoard('Plans');
  const thread = await startThread(aylin, board, saying('Surprise party'));
  const path = pathOf(board, thread, firstComment(thread));
  await aylin.request('DELETE', path);
  const during = await found(aylin, 'surprise');

  await aylin.request('POST', `${path}/restore`);

  expect([during, await found(aylin, 'surprise')]).toEqual([{}, { Plans: ['Surprise party'] }]);
});

it('SVE-02: with somebody mentioned should not find the comment by the name', async () => {
  const board = await aylin.createBoard('Plans');
  await startThread(aylin, board, saying('Please look, ', accountOf('aylin')));

  expect([await found(aylin, 'torun'), await found(aylin, 'please look')]).toEqual([
    {},
    { Plans: ['Please look,'] },
  ]);
});

// What leaves the document

it('WRK-06: with a change that is shown later should not find it before', async () => {
  const board = await aylin.createBoard('Plans');
  const note = await writeNote(board, 'Harmless');
  const documents = server.app.get(Documents);
  const { copy } = await documents.follow(board, () => undefined);
  const later = randomUUID();
  const { objects } = await documents.open(board);
  const example = objects.find(({ id }) => id === note);
  if (example === undefined) throw new Error('The note is there');
  await copy.change(async () => ({
    operations: [{ op: 'put', object: { ...example, id: later, texts: hiddenText(example) } }],
    shownAt: new Date(Date.now() + 60_000),
    result: null,
  }));

  await copy.saveSnapshot();

  expect(await found(aylin, 'revealed')).toEqual({});
});

function hiddenText(example: { texts: Record<string, unknown> }) {
  const content = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Revealed later' }] }],
  };
  return { text: { ...(example.texts.text as object), content } } as never;
}

it('WRK-13: with an object that leaves the document without being deleted should find nothing', async () => {
  const board = await aylin.createBoard('Plans');
  const note = await writeNote(board, 'Surprise party');
  await commentOn(note, 'Surprise!', board);
  const before = await search(aylin, 'surprise');
  const seq = (await server.app.get(Documents).standOf(board)).seq + 1;
  const entry = { seq, transaction: randomUUID(), operations: [{ op: 'delete', object: note }] };
  const hidden = {
    seq,
    saved: [{ entry, result: acceptedResult(entry as Entry, []) }] as SavedTransaction[],
    restored: [],
    // This is how hiding differs from deleting.
    deleted: [],
    removedTexts: new Map(),
  };

  await server.database
    .transaction()
    .execute((hiding) => saveChanges(hiding, board, hidden, new Date()));

  expect(before.boards[0]?.hits).toHaveLength(2);
  expect((await search(aylin, 'surprise')).boards).toEqual([]);
});

it('with a comment about a deleted note should not find the comment', async () => {
  const board = await aylin.createBoard('Plans');
  const note = await writeNote(board, 'A note');
  const thread = await commentOn(note, 'Surprise', board);
  const before = await search(aylin, 'surprise');

  await change(board, deletionOf(note));

  expect(before.boards[0]?.hits).toEqual([
    { type: 'comment', target: firstComment(thread), text: 'Surprise' },
  ]);
  expect((await search(aylin, 'surprise')).boards).toEqual([]);
});

it('ZUG-06 AK2: with a guest of the organization in a team should find the team but no projects', async () => {
  const { body } = await aylin.request('POST', '/api/teams', {
    body: { name: 'Garden club', color: 'ocean', sign: 'leaf' },
  });
  const team = (body as { id: Id }).id;
  await aylin.request('POST', `/api/teams/${team}/projects`, { body: { name: 'Garden 2027' } });
  await aylin.request('PUT', `/api/teams/${team}/members/${accountOf('lotte')}`, {
    body: { role: 'guest' },
  });

  const { teams, projects } = await search(lotte, 'garden');

  expect(teams.map(({ name }) => name)).toEqual(['Garden club']);
  expect(projects).toEqual([]);
});

it('with nobody signed in should refuse the search', async () => {
  const { status } = await fetch(`${server.url}/api/search?text=plans`);

  expect(status).toBe(401);
});

// Limits and older boards

it('with more boards than fit on a page should bring teams only with the first one', async () => {
  await aylin.request('POST', '/api/teams', {
    body: { name: 'Plan team', color: 'ocean', sign: 'leaf' },
  });
  for (let count = 0; count < 101; count += 1) await aylin.createBoard(`Plan ${String(count)}`);
  const first = await search(aylin, 'plan');

  const second = await search(aylin, 'plan', first.next ?? '');

  expect([first.boards.length, second.boards.length, second.next]).toEqual([100, 1, null]);
  expect([first.teams.length, second.teams.length]).toEqual([1, 0]);
});

it('B8: with 30 searches in a minute should refuse more', async () => {
  const statuses = [];
  for (let count = 0; count < 31; count += 1) {
    statuses.push((await emil.request('GET', '/api/search?text=plans')).status);
  }

  expect([statuses.at(29), statuses.at(30)]).toEqual([200, 429]);
});

it('with boards from before the search should index everything on them once', async () => {
  const board = await aylin.createBoard('Plans');
  await writeNote(board, 'Surprise party');
  await startThread(aylin, board, saying('Surprise!'));
  await sql`delete from board_text`.execute(server.database);
  await sql`update board_snapshot set indexed_seq = null`.execute(server.database);
  const before = await found(aylin, 'surprise');

  const first = await indexMissing(server.database, createClock());
  const second = await indexMissing(server.database, createClock());

  expect(before).toEqual({});
  // The two boards of the demo are from before as well.
  expect(first).toEqual({ names: 3, comments: 1, boards: 3 });
  expect(second).toEqual({ names: 0, comments: 0, boards: 0 });
  expect(await found(aylin, 'surprise')).toEqual({
    Plans: ['Surprise party', 'Surprise!'].toSorted(),
  });
});

it('SVE-02: with a snapshot of a server that does not know the search should catch up with the next one', async () => {
  const board = await aylin.createBoard('Plans');
  await writeNote(board, 'Surprise party');
  await sql`delete from board_text where source = 'object'`.execute(server.database);
  await sql`update board_snapshot set indexed_seq = null`.execute(server.database);

  await writeNote(board, 'Surprise cake');

  expect(await found(aylin, 'surprise')).toEqual({ Plans: ['Surprise cake', 'Surprise party'] });
});

// Servers that do not know the search, during an update

/** What such a server does not do. */
const forgetNotes = () => sql`delete from board_text_outdated`.execute(server.database);

it('SVE-02: with a note deleted by an older server should not find it after the last run', async () => {
  const board = await aylin.createBoard('Plans');
  const note = await writeNote(board, 'Surprise party');
  await change(board, deletionOf(note));
  await forgetNotes();
  const before = await found(aylin, 'surprise');

  await indexMissing(server.database, createClock());

  expect([before, await found(aylin, 'surprise')]).toEqual([{ Plans: ['Surprise party'] }, {}]);
});

it('SVE-02: with a note brought back by an older server should find it again', async () => {
  const board = await aylin.createBoard('Plans');
  const note = await writeNote(board, 'Surprise party');
  await change(board, deletionOf(note));
  await takeSnapshot(board);
  await change(board, restorationOf(note));
  await forgetNotes();

  await indexMissing(server.database, createClock());

  expect(await found(aylin, 'surprise')).toEqual({ Plans: ['Surprise party'] });
});

it('SVE-02: with a comment changed by an older server should only find what it says now', async () => {
  const board = await aylin.createBoard('Plans');
  await startThread(aylin, board, saying('Surprise party'));
  await startThread(aylin, board, saying('Look, ', accountOf('aylin')));
  await server.database
    .updateTable('comment')
    .set({ body: JSON.stringify(saying('Garden party')) })
    .where(sql<string>`body::text`, 'like', '%Surprise%')
    .execute();
  const before = await found(aylin, 'surprise');

  const { comments } = await indexMissing(server.database, createClock());

  expect(before).toEqual({ Plans: ['Surprise party'] });
  // The other comment is as it was, also where somebody is mentioned.
  expect(comments).toBe(1);
  expect(await found(aylin, 'surprise')).toEqual({});
  expect(await found(aylin, 'garden')).toEqual({ Plans: ['Garden party'] });
});

it('SVE-02: with a comment deleted by an older server should find nothing, also without another run', async () => {
  const board = await aylin.createBoard('Plans');
  const hidden = await startThread(aylin, board, saying('Surprise party'));
  await startThread(aylin, board, saying('Surprise cake'));
  const before = await found(aylin, 'surprise');
  await server.database
    .updateTable('comment')
    .set({ deleted_at: new Date(), deleted_by: accountOf('aylin') })
    .where('id', '=', firstComment(hidden))
    .execute();

  const deleted = await found(aylin, 'surprise');

  expect(before).toEqual({ Plans: ['Surprise cake', 'Surprise party'] });
  expect(deleted).toEqual({ Plans: ['Surprise cake'] });
});

it('SVE-04 AK4: with a comment erased for good should leave no entry behind', async () => {
  const board = await aylin.createBoard('Plans');
  const erased = await startThread(aylin, board, saying('Surprise party'));
  await startThread(aylin, board, saying('Surprise cake'));

  await sql`delete from comment where id = ${firstComment(erased)}::uuid`.execute(server.database);

  const { rows } = await sql<{ text: string }>`
    select text from board_text where source = 'comment'
  `.execute(server.database);
  expect(rows).toEqual([{ text: 'Surprise cake' }]);
  expect(await indexMissing(server.database, createClock())).toMatchObject({ comments: 0 });
});

it('SVE-02: with a board renamed by an older server should only find the new name', async () => {
  const board = await aylin.createBoard('Old name');
  await sql`update board set name = 'New title' where id = ${board}::uuid`.execute(server.database);

  const { names } = await indexMissing(server.database, createClock());

  // The two boards of the demo have no name in the index yet.
  expect(names).toBe(3);
  expect([await found(aylin, 'old name'), await found(aylin, 'new title')]).toEqual([
    {},
    { 'New title': ['New title'] },
  ]);
});
