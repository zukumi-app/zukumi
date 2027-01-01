import { randomUUID } from 'node:crypto';
import { kinds, limits, plainText, type Id } from '@zukumi/model';
import {
  boardPreviewSchema,
  type HiddenNoteDraft,
  type RoundSettings,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, richText, textOf, transaction } from './support/changes.ts';
import { createLink, joinedGuest } from './support/guests.ts';
import { countWaiting } from './support/locks.ts';
import { hiddenNote, save, startRound, wholeView } from './support/rounds.ts';
import { accountOf, signIn } from './support/server.ts';
import {
  announcementMs,
  patience,
  wholeBoard,
  tooLong,
  first,
  second,
  aylin,
  jonas,
  advance,
  join,
  sharedBoard,
  runningRound,
  read,
  reveal,
  revealed,
  submit,
  type Taken,
  byLocked,
  byFrame,
  byDeleted,
  almostFullRound,
  saveTogether,
  setUp,
  reset,
  tearDown,
} from './support/round-boards.ts';

beforeAll(setUp);

afterEach(reset);

afterAll(tearDown);

it('WRK-04 AK4: with a hidden note should show others a sheet and nothing of the text', async () => {
  const { round, reader, writer } = await runningRound();
  const note = hiddenNote(round);

  const result = await save(writer, note);

  const { entries } = await reader.next('entries');
  expect(result).toMatchObject({ status: 'saved', place: null });
  expect(entries[0]?.operations).toMatchObject([
    { op: 'create', object: { id: note.id, kind: 'hidden_sheet', props: note.place, texts: {} } },
  ]);
  expect(JSON.stringify(reader.messages)).not.toContain('Only for me');
});

it.each<[string, Partial<RoundSettings>, string[]]>([
  ['sheets', {}, ['hidden_sheet']],
  ['only the count', { others: 'count' }, []],
])(
  'BRD-01 AK4: with a round that shows others %s should keep its texts off the card',
  async (...[, settings, kindsShown]) => {
    const { board, round, writer } = await runningRound(settings);
    await save(writer, hiddenNote(round));

    const cards = await Promise.all(
      [aylin, jonas].map((client) =>
        client.get(`/api/boards/${board}/preview`, boardPreviewSchema),
      ),
    );

    for (const { objects } of cards) expect(objects.map(({ kind }) => kind)).toEqual(kindsShown);
    expect(JSON.stringify(cards)).not.toContain('Only for me');
  },
);

it('WRK-04 AK2: with changed text only should send no entry', async () => {
  const { board, round, writer } = await runningRound();
  const note = hiddenNote(round);
  await save(writer, note);
  const { seq } = await read(board);

  await save(writer, { ...note, version: 2, content: richText('Much longer than before') });

  expect((await read(board)).seq).toBe(seq);
});

it('WRK-04 AK4: with only the count shown should put nothing on the board', async () => {
  const { board, round, writer } = await runningRound({ others: 'count' });

  await save(writer, hiddenNote(round));

  expect(await read(board)).toMatchObject({ seq: 0, objects: [] });
});

it('WRK-04 AK8: with a note outside of the area should place it inside', async () => {
  const { round, writer } = await runningRound();

  const { place } = await save(writer, hiddenNote(round, { place: { x: 9_000, y: 100 } }));

  expect(place).toEqual({ x: 1_000, y: 100 });
});

it('WRK-04 AK8: with an open new note should refuse it, also from the moderator', async () => {
  const { reader, writer } = await runningRound();

  for (const { connection } of [{ connection: reader }, { connection: writer }]) {
    connection.send({ type: 'transactions', transactions: [transaction(newNote(randomUUID()))] });
  }

  const answers = await Promise.all([reader.next('results'), writer.next('results')]);
  expect(answers.flatMap(({ results }) => results)).toMatchObject([
    { status: 'rejected', reason: 'locked_by_round' },
    { status: 'rejected', reason: 'locked_by_round' },
  ]);
});

it('with a round only announced should still save open notes', async () => {
  const board = await sharedBoard();
  const writer = await join(jonas, board);
  await startRound(aylin, board);

  writer.send({ type: 'transactions', transactions: [transaction(newNote(randomUUID()))] });

  const { results } = await writer.next('results');
  expect(results).toMatchObject([{ status: 'accepted' }]);
});

/** Everything the server keeps of a hidden note. */
function storedNote(id: Id) {
  return first.database
    .selectFrom('hidden_note')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
}

it.each<[string, Partial<HiddenNoteDraft>]>([
  ['another text', { content: richText('Somebody else') }],
  ['another place', { place: { x: 700, y: 400 } }],
  ['a deletion', { content: null }],
])(
  'WRK-04 AK6: with %s for the hidden note of somebody else should refuse it and keep the note',
  async (...[, change]) => {
    const { board, round, reader, writer } = await runningRound();
    const note = hiddenNote(round);
    await save(writer, note);
    await reader.next('entries');
    const [sheet] = (await read(board)).objects;
    const before = await storedNote(note.id);

    const result = await save(reader, { ...note, version: 9, ...change });

    const after = await storedNote(note.id);
    await reveal(board, round);
    await revealed(reader);
    const { objects } = await read(board);
    expect(result).toMatchObject({ status: 'forbidden' });
    expect(after).toEqual(before);
    expect(objects).toMatchObject([{ props: { x: sheet?.props.x, y: sheet?.props.y } }]);
    expect(objects.map((object) => plainText(textOf(object).content))).toEqual(['Only for me']);
  },
);

it.each<[string, 'member' | 'guest', RoundSettings['others'], Taken]>([
  ['a locked note', 'member', 'sheets', byLocked],
  ['a locked note', 'member', 'count', byLocked],
  ['a locked note', 'guest', 'sheets', byLocked],
  ['a locked note', 'guest', 'count', byLocked],
  ['a frame', 'member', 'sheets', byFrame],
  ['a frame', 'member', 'count', byFrame],
  ['a deleted note', 'member', 'sheets', byDeleted],
  ['a deleted note', 'member', 'count', byDeleted],
])(
  'WRK-04 AK6, ZUS-05: with the id of %s should refuse the hidden note of a %s with others seeing %s',
  async (...[, role, others, { id, changes }]) => {
    const board = await sharedBoard();
    const { token } = await createLink(aylin, board);
    const client = role === 'guest' ? await joinedGuest(second.url, token) : jonas;
    const owner = await join(aylin, board);
    for (const operations of changes) await submit(owner, operations);
    const writer = await join(client, board);
    const { id: round } = await startRound(aylin, board, { others });
    advance(announcementMs);
    const { objects: before } = await read(board);

    const { status } = await save(writer, hiddenNote(round, { id }));

    expect(status).toBe('invalid');
    expect((await read(board)).objects).toEqual(before);
  },
);

it('WRK-04 AK6: with an open object that got the id of a hidden note since should keep both', async () => {
  const { board, round, reader, writer } = await runningRound({ others: 'count' });
  const note = hiddenNote(round);
  await save(writer, note);
  const props = { ...kinds.shape.defaults(), x: 5_000, y: 0, order: 'V00000' };
  await submit(writer, [{ op: 'create', object: note.id, kind: 'shape', props }]);

  await reveal(board, round);

  await revealed(reader);
  const { objects } = await read(board);
  expect(objects).toHaveLength(2);
  expect(objects.find(({ id }) => id === note.id)).toMatchObject({ kind: 'shape' });
  expect(plainText(textOf(objects.find(({ kind }) => kind === 'note')).content)).toBe(
    'Only for me',
  );
});

it('WRK-04 AK7: with a return on another instance should find the own notes again', async () => {
  const { board, round, writer } = await runningRound();
  const [kept, gone] = [hiddenNote(round), hiddenNote(round, { place: { x: 500, y: 100 } })];
  for (const note of [kept, gone]) await save(writer, note);
  await save(writer, { ...gone, version: 2, content: null });
  jonas.url = first.url;

  const returned = await join(jonas, board);

  jonas.url = second.url;
  const { notes } = await returned.next('own_hidden_notes');
  expect(notes).toEqual([{ ...kept, frame: null }]);
});

it('WRK-04 AK3: with the owner of the board connecting should send none of the notes', async () => {
  const { board, round, writer } = await runningRound();
  await save(writer, hiddenNote(round));

  const owner = await join(aylin, board);

  const { notes } = await owner.next('own_hidden_notes');
  expect(notes).toEqual([]);
});

it('WRK-05 AK2: with another session of the same person should not show anonymous notes', async () => {
  const { board, round, writer } = await runningRound({ names: 'anonymous' });
  await save(writer, hiddenNote(round));
  const elsewhere = await signIn(second.url, 'jonas');

  const other = await join(elsewhere, board);

  const { notes } = await other.next('own_hidden_notes');
  expect(notes).toEqual([]);
});

it('with an older version arriving late should keep the newer one and send it', async () => {
  const { round, writer } = await runningRound();
  const note = hiddenNote(round, { version: 3 });
  await save(writer, note);

  const result = await save(writer, { ...note, version: 2, content: richText('Old') });

  const { notes } = await writer.next('own_hidden_notes', (message) => message.notes.length > 0);
  expect(result.status).toBe('outdated');
  expect(notes).toEqual([{ ...note, frame: null }]);
});

it.each<[string, Partial<HiddenNoteDraft>, string]>([
  ['too much text', { content: richText('a'.repeat(12_001)) }, 'limit_reached'],
  ['a character the database cannot store', { content: richText('a\u0000b') }, 'invalid'],
])('with %s should refuse only this note', async (...[, overrides, status]) => {
  const { round, writer } = await runningRound();

  const result = await save(writer, hiddenNote(round, overrides));

  expect(result).toMatchObject({ status, place: null });
});

it('with somebody who may only look should refuse a hidden note before its text', async () => {
  const board = await sharedBoard('view');
  const reader = await join(jonas, board);
  const { id: round } = await startRound(aylin, board);

  const result = await save(reader, hiddenNote(round, { content: tooLong }));

  expect(result.status).toBe('forbidden');
});

it('with a round nobody knows should refuse a hidden note before its text', async () => {
  const { writer } = await runningRound();

  const result = await save(writer, hiddenNote(randomUUID(), { content: tooLong }));

  expect(result.status).toBe('round_over');
});

it('with a round nobody knows should refuse a late note before its text', async () => {
  const board = await sharedBoard();
  const { id, place, look } = hiddenNote(randomUUID());

  const { status } = await jonas.request(
    'POST',
    `/api/boards/${board}/rounds/${randomUUID()}/late`,
    {
      body: { id, place, look, content: tooLong },
    },
  );

  expect(status).toBe(404);
});

it('with somebody who may only look should refuse to start a round before reading the board', async () => {
  const board = await sharedBoard('view');
  const reading = vi.spyOn(second.app.get(Documents), 'read');
  onTestFinished(() => {
    reading.mockRestore();
  });

  const { status } = await jonas.request('POST', `/api/boards/${board}/rounds`, {
    body: { ...wholeView, area: wholeBoard },
  });

  expect(status).toBe(403);
  expect(reading).not.toHaveBeenCalled();
});

it('B8: with several notes at once and room for only one should save a single one', async () => {
  const { round, writer } = await almostFullRound();

  const answers = await saveTogether(
    writer,
    Array.from({ length: 5 }, () => hiddenNote(round)),
  );

  expect(answers).toEqual([...Array.from({ length: 4 }, () => 'limit_reached'), 'saved']);
});

it.each(['count', 'sheets'] as const)(
  'B8: with room for one more object on the board and others seeing %s should save a single note',
  async (others) => {
    const { board, round, writer } = await runningRound({ others });
    const { objects } = await read(board);
    const limitTo = (board_objects: number) =>
      first.database.updateTable('organization').set({ board_objects }).execute();
    await limitTo(objects.length + 1);
    onTestFinished(async () => {
      await limitTo(limits.objectsPerBoard);
    });
    const [note, other] = [hiddenNote(round), hiddenNote(round)];

    const added = await save(writer, note);
    const refused = await save(writer, other);
    const changed = await save(writer, { ...note, version: note.version + 1 });
    await save(writer, { ...note, version: note.version + 2, content: null });
    const next = await save(writer, { ...other, version: other.version + 1 });
    const again = await save(writer, { ...note, version: note.version + 3 });

    expect([added, refused, changed, next, again].map(({ status }) => status)).toEqual([
      'saved',
      'limit_reached',
      'saved',
      'saved',
      'limit_reached',
    ]);
  },
);

it.each(['one after the other', 'at once'])(
  'B8: with room for one more object and a hidden note and an open object sent %s should save only one',
  async (order) => {
    const { board, round, reader, writer } = await runningRound({ others: 'count' });
    const { objects } = await read(board);
    const limitTo = (board_objects: number) =>
      first.database.updateTable('organization').set({ board_objects }).execute();
    await limitTo(objects.length + 1);
    onTestFinished(async () => {
      await limitTo(limits.objectsPerBoard);
    });
    // Outside the round, where everybody may go on with anything but notes.
    const place = { x: 50_000, y: 50_000, order: 'V00000' };
    const props = { ...kinds.shape.defaults(), ...place };
    const change = transaction({ op: 'create', object: randomUUID(), kind: 'shape', props });

    const hidden = save(writer, hiddenNote(round));
    if (order === 'one after the other') await hidden;
    reader.send({ type: 'transactions', transactions: [change] });
    const { results } = await reader.next('results');

    const [opened] = results;
    const answers = [
      (await hidden).status,
      opened?.status === 'rejected' ? opened.reason : opened?.status,
    ];
    expect([
      ['saved', 'limit_reached'],
      ['limit_reached', 'accepted'],
    ]).toContainEqual(answers);
  },
);

it('WRK-04 AK7: with the last possible note sent twice at once should not call it one too many', async () => {
  const { round, writer } = await almostFullRound();
  const note = hiddenNote(round);

  const answers = await saveTogether(writer, [note, note]);

  expect(answers).toEqual(['outdated', 'saved']);
});

it('WRK-04 AK7: with a second tab open should show a new hidden note there as well', async () => {
  const { board, round, reader, writer } = await runningRound();
  const otherTab = await join(jonas, board);
  const note = hiddenNote(round);

  await save(writer, note);

  const { notes } = await otherTab.next('own_hidden_notes', (message) => message.notes.length > 0);
  expect(notes).toMatchObject([{ id: note.id, content: note.content }]);
  expect(reader.of('own_hidden_notes').flatMap((message) => message.notes)).toEqual([]);
});

it('with a note deleted before it was ever saved should not let an older version bring it back', async () => {
  const { round, writer } = await runningRound({ others: 'count' });
  const note = hiddenNote(round);

  const deleted = await save(writer, { ...note, version: note.version + 1, content: null });
  const late = await save(writer, note);

  const { rows } = await sql`
    select content from hidden_note where id = ${note.id}
  `.execute(first.database);
  expect([deleted.status, late.status]).toEqual(['saved', 'outdated']);
  expect(rows).toEqual([{ content: null }]);
});

it('ZUG-10 AK4: with the right lowered while a note is being saved should refuse it', async () => {
  const { board, round, writer } = await runningRound({ others: 'count' });
  // A new note holds the lock of the board, and rights cannot change meanwhile.
  const note = hiddenNote(round);
  await save(writer, note);

  const { saving } = await first.database.transaction().execute(async (lock) => {
    // The note has passed everything that is asked before the lock.
    await sql`select from round where id = ${round} for update`.execute(lock);
    const running = save(writer, { ...note, version: note.version + 1 });
    await vi.waitUntil(async () => (await countWaiting(lock)) === 1, patience);
    await aylin.share(board, accountOf('jonas'), 'view');
    return { saving: running };
  });

  expect(await saving).toMatchObject({ status: 'forbidden' });
});
