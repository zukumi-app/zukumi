import { randomUUID } from 'node:crypto';
import {
  acceptedResult,
  emptyTextField,
  kinds,
  orderBetween,
  type Entry,
  type Id,
  type NewObject,
  type Operation,
} from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createClock } from '../src/clock.ts';
import { saveChanges, saveSnapshot } from '../src/document/document-store.ts';
import { Documents } from '../src/document/documents.ts';
import { indexMissing } from '../src/search/index-boards.ts';
import { newNote, newText, richText, transaction } from './support/changes.ts';
import { accountOf, startServer } from './support/server.ts';
import { firstComment, pathOf, reply, saying, somewhere, startThread } from './support/talk.ts';
import {
  server,
  aylin,
  search,
  found,
  change,
  takeSnapshot,
  writeNote,
  commentOn,
  deletionOf,
  restorationOf,
  forgetNotes,
  prepare,
  reset,
} from './support/search.ts';

beforeEach(prepare);

afterEach(reset);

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
  async (...[, deleteAndUndo]) => {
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
  await writeNote(board, 'Harmless');
  const documents = server.app.get(Documents);
  const { copy } = await documents.follow(board, () => undefined);
  const later = randomUUID();
  const object: NewObject = {
    id: later,
    kind: 'note',
    props: { ...kinds.note.defaults(), x: 0, y: 0, order: 'V00000' },
    texts: { text: { ...emptyTextField(later), content: richText('Revealed later') } },
  };
  await copy.change(() =>
    Promise.resolve({
      operations: [{ op: 'put', object }],
      shownAt: new Date(Date.now() + 60_000),
      result: null,
    }),
  );

  await copy.saveSnapshot();

  expect(await found(aylin, 'revealed')).toEqual({});
});

it('WRK-13: with an object that leaves the document without being deleted should find nothing', async () => {
  const board = await aylin.createBoard('Plans');
  const note = await writeNote(board, 'Surprise party');
  await commentOn(note, 'Surprise!', board);
  const before = await search(aylin, 'surprise');
  const seq = (await server.app.get(Documents).standOf(board)).seq + 1;
  const entry: Entry = {
    seq,
    transaction: randomUUID(),
    operations: [{ op: 'delete', object: note }],
  };
  const hidden = {
    seq,
    saved: [{ entry, result: acceptedResult(entry, []) }],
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
  expect(first).toEqual({ names: 3, comments: 1, boards: 3, unreadable: [] });
  expect(second).toEqual({ names: 0, comments: 0, boards: 0, unreadable: [] });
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

it('with one damaged board should index all others and find nothing outdated in it', async () => {
  const [damaged, intact] = [await aylin.createBoard('Damaged'), await aylin.createBoard('Intact')];
  await writeNote(damaged, 'Surprise party');
  await writeNote(intact, 'Surprise cake');
  await sql`update board_snapshot set indexed_seq = null`.execute(server.database);
  await sql`
    update board_snapshot set objects = '[{"id": "broken"}]'::jsonb where board_id = ${damaged}::uuid
  `.execute(server.database);

  const { unreadable } = await indexMissing(server.database, createClock());

  expect(unreadable).toEqual([damaged]);
  expect(await found(aylin, 'surprise')).toEqual({ Intact: ['Surprise cake'] });
});

it('with thousands of boards should index their names in several transactions', async () => {
  const board = await aylin.createBoard('Plans');
  await sql`
    insert into board (id, organization_id, owner_id, created_by, name, language, epoch, creation_key)
    select gen_random_uuid(), organization_id, owner_id, created_by, name, language, epoch, gen_random_uuid()
    from board, generate_series(1, 2100) where id = ${board}::uuid
  `.execute(server.database);
  const beginning = vi.spyOn(server.database, 'transaction');

  const { names } = await indexMissing(server.database, createClock());

  expect(names).toBeGreaterThanOrEqual(2_100);
  // Three pages of names, and one more of each kind that has nothing left.
  expect(beginning.mock.calls.length).toBeGreaterThanOrEqual(5);
});
