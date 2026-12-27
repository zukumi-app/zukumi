import { randomUUID } from 'node:crypto';
import {
  boardDetailsSchema,
  boardDocumentSchema,
  boardPreviewSchema,
  kinds,
  limits,
  plainText,
  type BoardDocument,
  type HiddenNoteDraft,
  type Id,
  type Operation,
  type RoundSettings,
  workshopStateSchema,
} from '@zukumi/model';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { HiddenNotes } from '../src/rounds/hidden-notes.ts';
import { newNote, newText, richText, textOf, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { createLink, joinedGuest } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { countWaiting, queueBehindLock } from './support/locks.ts';
import { hiddenNote, save, startRound, wholeView } from './support/rounds.ts';
import { accountOf, signIn, startServer, type TestServer } from './support/server.ts';

const announcementMs = 5_000;
/** Countdown and the time for last versions. */
const untilRevealMs = 6_000;
const lateInCountdownMs = 4_000;
/** From then on others may take over the moderation. */
const goneForMs = 2 * 60_000 + 1;
const patience = { timeout: 10_000, interval: 20 };
const wholeBoard = { type: 'board' } as const;
/** Too large to be part of a time by chance, as seconds with their fraction would be. */
const pointer = { x: 1_234.25, y: 5_678.75 };
/** Refused as soon as somebody looks at it. */
const tooLong = richText('a'.repeat(12_001));
const oneLook = { format: 'normal', scale: 1, color: 'straw' } as const;
const anonymous = { names: 'anonymous', others: 'count', look: oneLook } as const;
let first: TestServer;
let second: TestServer;
/** Owner of every board, moderates on the first instance. */
let aylin: Client;
/** Writes on the second instance. */
let jonas: Client;
let opened: LiveConnection[] = [];

beforeAll(async () => {
  first = await startServer();
  second = await startServer({ databaseUrl: first.databaseUrl });
  [aylin, jonas] = await Promise.all([first.signIn('aylin'), second.signIn('jonas')]);
});

afterEach(async () => {
  for (const { socket } of opened) socket.terminate();
  await Promise.all(opened.map(({ closed }) => closed));
  opened = [];
});

afterAll(async () => {
  await Promise.all([first.close(), second.close()]);
});

function advance(milliseconds: number): void {
  for (const server of [first, second]) server.advanceTime(milliseconds);
}

async function join(client: Client, board: Id): Promise<LiveConnection> {
  const connection = await LiveConnection.join(client, board);
  opened.push(connection);
  return connection;
}

async function sharedBoard(right = 'edit'): Promise<Id> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), right);
  return board;
}

/** A round that has begun, with somebody writing on the other instance. */
async function runningRound(settings: Partial<RoundSettings> = {}) {
  const board = await sharedBoard();
  const reader = await join(aylin, board);
  const writer = await join(jonas, board);
  const { id: round } = await startRound(aylin, board, settings);
  advance(announcementMs);
  return { board, round, reader, writer };
}

function read(board: Id, client = aylin): Promise<BoardDocument> {
  return client.get(`/api/boards/${board}/document`, boardDocumentSchema);
}

/** Ends the round and lets the clock run until its notes are due. */
async function reveal(board: Id, round: Id): Promise<void> {
  await aylin.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);
  advance(untilRevealMs);
}

function revealed(connection: LiveConnection) {
  return connection.next('entries', ({ entries }) =>
    entries.some(({ shownAt }) => shownAt !== undefined),
  );
}

async function untilRevealed(round: Id): Promise<void> {
  await vi.waitUntil(async () => {
    const { rows } = await sql`
      select from round where id = ${round} and shown_at is not null
    `.execute(first.database);
    return rows.length === 1;
  }, patience);
}

/** Changes the board openly and makes sure that the server has saved it. */
async function submit(connection: LiveConnection, operations: Operation[]): Promise<void> {
  const change = transaction(...operations);
  connection.send({ type: 'transactions', transactions: [change] });
  const { results } = await connection.next('results', (message) =>
    message.results.some((result) => result.transaction === change.id),
  );
  if (results.some(({ status }) => status !== 'accepted')) {
    throw new Error('The change was not saved');
  }
}

async function countRows(table: string): Promise<number> {
  const { rows } = await sql`select from ${sql.table(table)}`.execute(first.database);
  return rows.length;
}

it('WRK-04 AK1: with a round started should announce it five seconds ahead', async () => {
  const board = await sharedBoard();
  const askedAt = Date.now();

  const round = await startRound(aylin, board, { durationMs: 60_000 });

  const startsAt = Date.parse(round.startsAt);
  expect(round).toMatchObject({ area: wholeView.area, names: 'shown', others: 'sheets' });
  expect(startsAt - askedAt).toBeGreaterThanOrEqual(announcementMs - 50);
  expect(Date.parse(round.endsAt ?? '') - startsAt).toBe(60_000);
});

it('WRK-04 AK1, WRK-05 AK1: with a round started should tell everybody its area, time and names', async () => {
  const board = await sharedBoard();

  const started = await startRound(aylin, board, { ...anonymous, durationMs: 60_000 });

  const { round } = await jonas.get(`/api/boards/${board}/workshop`, workshopStateSchema);
  expect(round).toEqual(started);
  expect(round).toMatchObject({ area: wholeView.area, durationMs: 60_000, names: 'anonymous' });
});

it('WRK-05 AK1: with an anonymous round running should not start over with names', async () => {
  const { board } = await runningRound(anonymous);

  const { status } = await aylin.request('POST', `/api/boards/${board}/rounds`, {
    body: wholeView,
  });

  const { round } = await jonas.get(`/api/boards/${board}/workshop`, workshopStateSchema);
  expect(status).toBe(409);
  expect(round).toMatchObject({ names: 'anonymous', others: 'count' });
});

it('with a round already running should refuse another one', async () => {
  const { board } = await runningRound();

  const { status, body } = await aylin.request('POST', `/api/boards/${board}/rounds`, {
    body: wholeView,
  });

  expect(status).toBe(409);
  expect(body).toMatchObject({ code: 'round_running' });
});

it('WRK-01 AK4: with somebody else moderating should not let others start or end a round', async () => {
  const { board, round } = await runningRound();

  const { status } = await jonas.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);

  expect(status).toBe(403);
});

it('WRK-01 AK3: with the moderator gone should keep the round going until somebody else reveals', async () => {
  const { board, round, reader, writer } = await runningRound();
  await save(writer, hiddenNote(round));
  reader.socket.terminate();
  await reader.closed;
  advance(goneForMs);
  const { round: before } = await jonas.get(`/api/boards/${board}/workshop`, workshopStateSchema);

  const { status } = await jonas.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);

  advance(untilRevealMs);
  await revealed(writer);
  expect(before).toMatchObject({ id: round, shownAt: null });
  expect(status).toBe(200);
  expect((await read(board, jonas)).objects).toMatchObject([{ kind: 'note' }]);
});

it('WRK-05 AK1: with an anonymous round should show only the count and one look for all', async () => {
  const board = await sharedBoard();

  const round = await startRound(aylin, board, { names: 'anonymous', others: 'sheets' });

  expect(round).toMatchObject({
    others: 'count',
    look: { format: 'normal', scale: 1, color: 'straw' },
  });
});

it('WRK-04 AK10: with somebody who may only comment should tell their number before the start', async () => {
  const board = await sharedBoard('comment');
  await Promise.all([join(aylin, board), join(jonas, board)]);
  const path = `/api/boards/${board}/rounds/preview`;

  const preview = await vi.waitUntil(async () => {
    const { body } = await aylin.request('POST', path, { body: wholeView });
    return (body as { present: number }).present === 2 ? body : null;
  }, patience);

  expect(preview).toEqual({ present: 2, cannotWrite: 1, frames: 0 });
});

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
  async (_case, settings, kindsShown) => {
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

it('WRK-04 AK6: with the hidden note of somebody else should refuse to change it', async () => {
  const { round, reader, writer } = await runningRound();
  const note = hiddenNote(round);
  await save(writer, note);

  const result = await save(reader, { ...note, version: 9, content: null });

  expect(result).toMatchObject({ status: 'forbidden' });
  expect(await countRows('hidden_note')).toBeGreaterThan(0);
});

it.each<[string, Partial<HiddenNoteDraft>]>([
  ['another text', { content: richText('Somebody else') }],
  ['another place', { place: { x: 700, y: 400 } }],
])(
  'WRK-04 AK6: with %s for the hidden note of somebody else should refuse it and keep the note',
  async (_, change) => {
    const { board, round, reader, writer } = await runningRound();
    const note = hiddenNote(round);
    await save(writer, note);
    await reader.next('entries');
    const [sheet] = (await read(board)).objects;

    const result = await save(reader, { ...note, version: 9, ...change });

    await reveal(board, round);
    await revealed(reader);
    const { objects } = await read(board);
    expect(result).toMatchObject({ status: 'forbidden' });
    expect(objects).toMatchObject([{ props: { x: sheet?.props.x, y: sheet?.props.y } }]);
    expect(objects.map((object) => plainText(textOf(object).content))).toEqual(['Only for me']);
  },
);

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

it.each<[string, 'member' | 'guest', RoundSettings['others'], Id, Operation[], Operation[]]>([
  ['a locked note', 'member', 'sheets', locked, lockedNote, []],
  ['a locked note', 'member', 'count', locked, lockedNote, []],
  ['a locked note', 'guest', 'sheets', locked, lockedNote, []],
  ['a locked note', 'guest', 'count', locked, lockedNote, []],
  ['a frame', 'member', 'sheets', framed, frameWithNote, []],
  ['a frame', 'member', 'count', framed, frameWithNote, []],
  ['a deleted note', 'member', 'sheets', locked, lockedNote, [{ op: 'delete', object: locked }]],
  ['a deleted note', 'member', 'count', locked, lockedNote, [{ op: 'delete', object: locked }]],
])(
  'WRK-04 AK6, ZUS-05: with the id of %s should refuse the hidden note of a %s with others seeing %s',
  async (_case, role, others, id, creating, deleting) => {
    const board = await sharedBoard();
    const { token } = await createLink(aylin, board);
    const client = role === 'guest' ? await joinedGuest(second.url, token) : jonas;
    const owner = await join(aylin, board);
    for (const operations of [creating, deleting]) {
      if (operations.length > 0) await submit(owner, operations);
    }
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
])('with %s should refuse only this note', async (_case, overrides, status) => {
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

/** A round in which Jonas may only add one more note. */
async function almostFullRound() {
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
async function saveTogether(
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

it('B8: with several notes at once and room for only one should save a single one', async () => {
  const { round, writer } = await almostFullRound();

  const answers = await saveTogether(
    writer,
    Array.from({ length: 5 }, () => hiddenNote(round)),
  );

  expect(answers).toEqual([...Array.from({ length: 4 }, () => 'limit_reached'), 'saved']);
});

it('WRK-04 AK7: with the last possible note sent twice at once should not call it one too many', async () => {
  const { round, writer } = await almostFullRound();
  const note = hiddenNote(round);

  const answers = await saveTogether(writer, [note, note]);

  expect(answers).toEqual(['outdated', 'saved']);
});

it('WRK-04 AK9: with people done should show everybody the numbers without names', async () => {
  const { board, round, reader, writer } = await runningRound({ others: 'count' });
  await save(writer, hiddenNote(round));

  await jonas.request('PUT', `/api/boards/${board}/rounds/${round}/done`);
  advance(5_000);

  const message = await reader.next('round_progress', ({ done }) => done === 1);
  expect(message).toEqual({
    type: 'round_progress',
    round,
    notes: [{ frame: null, count: 1 }],
    done: 1,
    total: 2,
  });
});

it('WRK-04 AK9: with somebody going on writing should take them back out of the number', async () => {
  const { board, round, reader } = await runningRound();
  const path = `/api/boards/${board}/rounds/${round}/done`;
  await jonas.request('PUT', path);
  advance(5_000);
  await reader.next('round_progress', ({ done }) => done === 1);

  await jonas.request('DELETE', path);

  advance(5_000);
  const last = await reader.until('a report without anybody done', () => {
    const report = reader.of('round_progress').at(-1);
    return report?.done === 0 ? report : undefined;
  });
  expect(last).toMatchObject({ done: 0, total: 2 });
});

it.each(['comment', 'view'])(
  'WRK-04 AK10: with somebody whose right is only to %s should not count them among the writers',
  async (right) => {
    const board = await sharedBoard(right);
    const [reader] = await Promise.all([join(aylin, board), join(jonas, board)]);
    await startRound(aylin, board);

    advance(announcementMs);

    expect(await reader.next('round_progress')).toMatchObject({ done: 0, total: 1 });
  },
);

it('WRK-04 AK4: with notes in several frames should tell their number in each and outside', async () => {
  const board = await sharedBoard();
  const [reader, writer] = [await join(aylin, board), await join(jonas, board)];
  const [left, right] = [randomUUID(), randomUUID()];
  const frameAt = (object: Id, x: number, order: string): Operation => ({
    op: 'create',
    object,
    kind: 'frame',
    props: { ...kinds.frame.defaults(), x, y: 0, width: 800, height: 600, order },
  });
  await submit(reader, [frameAt(left, 0, 'V00001'), frameAt(right, 3_000, 'V00002')]);
  const { id: round } = await startRound(aylin, board, { area: wholeBoard, others: 'count' });
  advance(announcementMs);

  for (const x of [100, 400, 3_100, 9_000]) {
    await save(writer, hiddenNote(round, { place: { x, y: 100 } }));
  }

  advance(5_000);
  const { notes } = await reader.next('round_progress', (report) =>
    report.notes.some(({ frame }) => frame === null),
  );
  expect(new Map(notes.map(({ frame, count }) => [frame, count]))).toEqual(
    new Map([
      [left, 2],
      [right, 1],
      [null, 1],
    ]),
  );
});

it('WRK-04 AK5: with somebody moving during the round should not tell anybody', async () => {
  const { board, reader, writer } = await runningRound();
  // Both instances know by now that the round has begun.
  await Promise.all([reader.next('round_progress'), writer.next('round_progress')]);
  writer.send({
    type: 'presence',
    presence: { pointer, selection: [], writing: randomUUID(), moving: null },
  });

  const late = await join(jonas, board);

  // Whoever has come later proves that the movement would have arrived.
  const { connection } = await late.next('welcome');
  await reader.next('presence', ({ joined }) =>
    joined.some((person) => person.connection === connection),
  );
  const everything = JSON.stringify([reader, late].map(({ messages }) => messages));
  expect(everything).not.toContain(String(pointer.x));
});

it('WRK-06 AK1, AK3: with the round revealed should send all notes at once with one time', async () => {
  const { board, round, reader, writer } = await runningRound();
  const notes = [hiddenNote(round), hiddenNote(round, { place: { x: 500, y: 100 } })];
  for (const note of notes) await save(writer, note);

  await reveal(board, round);

  const [here, there] = await Promise.all([revealed(reader), revealed(writer)]);
  const { objects } = await read(board);
  expect(here.entries).toHaveLength(1);
  expect(there.entries).toEqual(here.entries);
  expect(objects).toHaveLength(2);
  expect(objects.map((object) => plainText(textOf(object).content))).toEqual([
    'Only for me',
    'Only for me',
  ]);
  expect(objects.map(({ props }) => 'author' in props && props.author)).toEqual([
    accountOf('jonas'),
    accountOf('jonas'),
  ]);
});

it.each(['withheld', 'anonymous'] as const)(
  'NOT-07 AK3, AK4: with names %s should reveal notes without an author',
  async (names) => {
    const { board, round, reader, writer } = await runningRound({ names });
    await save(writer, hiddenNote(round));

    await reveal(board, round);

    await revealed(reader);
    const { objects } = await read(board);
    expect(objects).toMatchObject([{ kind: 'note', props: { author: null } }]);
  },
);

it('NOT-07 AK4: with names shown on the board afterwards should keep the rule of the round', async () => {
  const { board, round, reader, writer } = await runningRound({ names: 'withheld' });
  await save(writer, hiddenNote(round));
  await reveal(board, round);
  await revealed(reader);
  const { version } = await aylin.get(`/api/boards/${board}`, boardDetailsSchema);

  const { status } = await aylin.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': `"${String(version)}"` },
    body: { authorDisplay: 'always' },
  });

  expect(status).toBe(200);
  expect((await read(board)).objects).toMatchObject([{ kind: 'note', props: { author: null } }]);
});

it('WRK-05 AK3: with a look of its own in an anonymous round should store and reveal the note like all others', async () => {
  const { board, round, reader, writer } = await runningRound(anonymous);
  await save(writer, hiddenNote(round, { look: { format: 'normal', scale: 2, color: 'mint' } }));
  const { rows } = await sql<{ look: object }>`
    select look from hidden_note where round_id = ${round}
  `.execute(first.database);

  await reveal(board, round);

  await revealed(reader);
  expect(rows).toEqual([{ look: oneLook }]);
  expect((await read(board)).objects).toMatchObject([{ kind: 'note', props: oneLook }]);
});

it('WRK-06 AK2: with an empty note should reveal nothing of it', async () => {
  const { board, round, reader, writer } = await runningRound();
  await save(writer, hiddenNote(round, { content: richText('') }));

  await reveal(board, round);

  await revealed(reader);
  expect((await read(board)).objects).toEqual([]);
});

/** Puts a content directly where a hidden note is stored, as an older version could have accepted it. */
async function store(note: Id, content: unknown): Promise<void> {
  await sql`
    update hidden_note set content = ${JSON.stringify(content)}::jsonb where id = ${note}
  `.execute(first.database);
}

it('WRK-06 AK1: with more formatting than anybody could save now should still reveal all of it', async () => {
  const { board, round, reader, writer } = await runningRound();
  const note = hiddenNote(round);
  await save(writer, note);
  const [bold, italic, underline] = (['bold', 'italic', 'underline'] as const).map((type) => ({
    type,
  }));
  const content = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: Array.from({ length: 2_000 }, (_, index) => ({
          type: 'text',
          text: 'words',
          marks: [[bold], [bold, italic], [bold, italic, underline], [bold, italic]][index % 4],
        })),
      },
    ],
  };
  await store(note.id, content);

  await reveal(board, round);

  await revealed(reader);
  const [object] = (await read(board)).objects;
  expect(object && textOf(object).content).toEqual(content);
});

it('WRK-06 AK4: with a stored note that cannot be built should reveal its words and all others', async () => {
  const { board, round, reader, writer } = await runningRound();
  const broken = hiddenNote(round);
  await save(writer, broken);
  await save(writer, hiddenNote(round, { place: { x: 500, y: 100 }, content: richText('Fine') }));
  const unknown = [{ type: 'text', text: 'Broken', marks: [{ type: 'blink' }] }];
  await store(broken.id, { type: 'doc', content: [{ type: 'paragraph', content: unknown }] });

  await reveal(board, round);

  await revealed(reader);
  const { objects } = await read(board);
  expect(objects.map((object) => plainText(textOf(object).content)).toSorted()).toEqual([
    'Broken',
    'Fine',
  ]);
});

it('WRK-06 AK2: with a note changed until the last moment should reveal how it was then', async () => {
  const { board, round, reader, writer } = await runningRound();
  const note = hiddenNote(round);
  await save(writer, note);
  await aylin.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);
  advance(lateInCountdownMs);
  const last = { ...note, version: 2, content: richText('Finished in time') };

  const result = await save(writer, last);

  advance(untilRevealMs - lateInCountdownMs);
  await revealed(reader);
  const { objects } = await read(board);
  expect(result.status).toBe('saved');
  expect(objects.map((object) => plainText(textOf(object).content))).toEqual(['Finished in time']);
});

it('WRK-06 AK2: with the countdown stopped should go on without an end', async () => {
  const { board, round } = await runningRound({ durationMs: 10_000 });
  await aylin.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);

  const { status, body } = await aylin.request(
    'POST',
    `/api/boards/${board}/rounds/${round}/continue`,
  );

  expect(status).toBe(200);
  expect(body).toMatchObject({ round: { endsAt: null, remainingMs: null, shownAt: null } });
});

it('with a note that arrives after the reveal should say that the round is over', async () => {
  const { board, round, reader, writer } = await runningRound();
  await reveal(board, round);
  await untilRevealed(round);

  const result = await save(writer, hiddenNote(round));

  expect(result.status).toBe('round_over');
  expect(reader.of('hidden_results')).toEqual([]);
});

it.each<[RoundSettings['names'], string | null]>([
  ['shown', accountOf('jonas')],
  ['withheld', null],
  ['anonymous', null],
])(
  'with a late note after a round with names %s should add it once by the same rule',
  async (names, author) => {
    const { board, round, reader } = await runningRound({ names });
    await reveal(board, round);
    await untilRevealed(round);
    advance(1_000);
    const { id, place, look, content } = hiddenNote(round);
    const path = `/api/boards/${board}/rounds/${round}/late`;

    const answers = [
      await jonas.request('POST', path, { body: { id, place, look, content } }),
      await jonas.request('POST', path, { body: { id, place, look, content } }),
    ];

    await reader.next('entries');
    expect(answers.map(({ status }) => status)).toEqual([204, 204]);
    expect((await read(board)).objects).toMatchObject([{ id, kind: 'note', props: { author } }]);
  },
);

it.each([
  ['23 hours 59 minutes', { status: 204, body: undefined, notes: 1 }],
  ['24 hours', { status: 409, body: { code: 'round_over' }, notes: 0 }],
])(
  'with a late note %s after the reveal should take it only within a day',
  async (since, expected) => {
    const { board, round } = await runningRound({ names: 'anonymous', others: 'count' });
    await reveal(board, round);
    await untilRevealed(round);
    advance(1_000);
    // Nobody would still be signed in if the clock went on that far.
    await sql`
      update round set shown_at = shown_at - ${since}::interval where id = ${round}
    `.execute(first.database);
    const { id, place, look, content } = hiddenNote(round);

    const answer = await jonas.request('POST', `/api/boards/${board}/rounds/${round}/late`, {
      body: { id, place, look, content },
    });

    const { objects } = await read(board);
    expect({ ...answer, notes: objects.length }).toMatchObject(expected);
  },
);

it('WRK-06 AK4: with a note saved while the board is locked should be part of the reveal', async () => {
  const { board, round, reader, writer } = await runningRound();
  const note = hiddenNote(round);

  const [result] = await queueBehindLock(first.database, board, [() => save(writer, note)]);
  await reveal(board, round);

  await revealed(reader);
  expect(result?.status).toBe('saved');
  expect((await read(board)).objects).toMatchObject([{ id: note.id }]);
});

it('WRK-04 AK1: with a frame as the area should lock it and place notes in it', async () => {
  const board = await sharedBoard();
  const frame = randomUUID();
  const reader = await join(aylin, board);
  const writer = await join(jonas, board);
  const props = { ...kinds.frame.defaults(), x: 3_000, y: 0, order: 'V00000' };
  const create = { op: 'create', object: frame, kind: 'frame', props } as const;
  reader.send({
    type: 'transactions',
    transactions: [transaction(create, newText(frame, 'Ideas'))],
  });
  await reader.next('results');
  const { id: round } = await startRound(aylin, board, { area: { type: 'frame', frame } });
  advance(announcementMs);
  await save(writer, hiddenNote(round));

  reader.send({
    type: 'transactions',
    transactions: [transaction({ op: 'delete', object: frame })],
  });

  const { results } = await reader.next('results', (message) =>
    message.results.some(({ status }) => status === 'rejected'),
  );
  const sheets = (await read(board)).objects.filter(({ kind }) => kind === 'hidden_sheet');
  expect(results).toMatchObject([{ reason: 'locked_by_round' }]);
  expect(sheets).toMatchObject([{ props: { parent: frame } }]);
  expect(sheets[0]?.props.x).toBeGreaterThanOrEqual(3_000);
});

it('WRK-04 AK11: with a full frame that is as high as it can be should leave a board everybody can open', async () => {
  const board = await sharedBoard();
  const [reader, writer] = [await join(aylin, board), await join(jonas, board)];
  const [frame, cover] = [randomUUID(), randomUUID()];
  const place = { x: 0, y: 0, order: 'V00000', width: 1_000, height: 100_000 };
  await submit(reader, [
    { op: 'create', object: frame, kind: 'frame', props: { ...kinds.frame.defaults(), ...place } },
    { op: 'create', object: cover, kind: 'shape', props: { ...kinds.shape.defaults(), ...place } },
  ]);
  const { id: round } = await startRound(aylin, board, { area: { type: 'frame', frame } });
  advance(announcementMs);

  const { status } = await save(writer, hiddenNote(round));
  const during = await read(board);
  const workshop = await aylin.get(`/api/boards/${board}/workshop`, workshopStateSchema);
  await reveal(board, round);
  await revealed(reader);

  const after = await read(board);
  expect(status).toBe('saved');
  expect([during, after].map(({ objects }) => objects.length)).toEqual([3, 3]);
  expect(after.objects.find(({ id }) => id === frame)?.props).toMatchObject({ height: 100_000 });
  expect(workshop.round?.area).toMatchObject({ rect: { height: 100_000 } });
});

it('WRK-04 AK1, AK8: with the whole board as the area should hide new notes and leave everything else open', async () => {
  const board = await sharedBoard();
  const [reader, writer] = [await join(aylin, board), await join(jonas, board)];
  const open = randomUUID();
  const empty = randomUUID();
  await submit(reader, [newNote(open), newText(open, 'Before'), newNote(empty)]);
  const { id: round, area } = await startRound(aylin, board, { area: wholeBoard });
  advance(announcementMs);
  const far = { x: 40_000, y: -9_000 };
  const shape = { ...kinds.shape.defaults(), x: 0, y: 600, order: 'V00000' };
  const written = (await read(board)).objects.find(({ id }) => id === open);

  const { status, place } = await save(writer, hiddenNote(round, { place: far }));
  await submit(writer, [
    newText(open, 'Changed', textOf(written)),
    { op: 'create', object: randomUUID(), kind: 'shape', props: shape },
  ]);
  const refused = [transaction(newNote(randomUUID())), transaction(newText(empty, 'Too open'))];
  writer.send({ type: 'transactions', transactions: refused });

  const { results } = await writer.next('results', (message) =>
    message.results.some(({ transaction }) => transaction === refused.at(-1)?.id),
  );
  expect(area).toEqual({ type: 'board' });
  expect([status, place]).toEqual(['saved', null]);
  expect(results).toMatchObject([
    { status: 'rejected', reason: 'locked_by_round' },
    { status: 'rejected', reason: 'locked_by_round' },
  ]);
  expect((await read(board)).objects).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: 'hidden_sheet',
        props: expect.objectContaining(far) as object,
      }),
    ]),
  );
});

it.each<[RoundSettings['others'], object]>([
  ['sheets', { x: 40_000, y: 0 }],
  // Beside what lay there before the round. Its own place could tell who has written it.
  ['count', { x: 520, y: 120 }],
])(
  'WRK-05 AK3, WRK-06 AK6: with the whole board and others seeing %s should reveal the note at %j',
  async (others, place) => {
    const board = await sharedBoard();
    const [reader, writer] = [await join(aylin, board), await join(jonas, board)];
    await submit(reader, [newNote(randomUUID(), { x: 100, y: 100 })]);
    const { id: round } = await startRound(aylin, board, { area: wholeBoard, others });
    advance(announcementMs);
    const note = hiddenNote(round, { place: { x: 40_000, y: 0 } });
    await save(writer, note);

    await reveal(board, round);

    await revealed(reader);
    const { objects } = await read(board);
    expect(objects.find(({ id }) => id === note.id)).toMatchObject({ kind: 'note', props: place });
  },
);

it('WRK-05 AK3: with the notes revealed should not lay them down in the order of their ids', async () => {
  const { board, round, reader, writer } = await runningRound({
    area: wholeBoard,
    others: 'count',
  });
  const notes = Array.from({ length: 12 }, () => hiddenNote(round));
  for (const note of notes) await save(writer, note);

  await reveal(board, round);

  await revealed(reader);
  const { objects } = await read(board);
  const inRows = objects.toSorted((a, b) => a.props.y - b.props.y || a.props.x - b.props.x);
  expect(objects).toHaveLength(12);
  expect(inRows.map(({ id }) => id)).not.toEqual(notes.map(({ id }) => id).toSorted());
});

it('WRK-05 AK4: with the whole board as the area should count all of its frames before the start', async () => {
  const board = await sharedBoard();
  const reader = await join(aylin, board);
  const frameAt = (x: number): Operation => ({
    op: 'create',
    object: randomUUID(),
    kind: 'frame',
    props: { ...kinds.frame.defaults(), x, y: 0, order: 'V00000' },
  });
  await submit(reader, [frameAt(0), frameAt(90_000)]);

  const { body } = await aylin.request('POST', `/api/boards/${board}/rounds/preview`, {
    body: { ...wholeView, area: wholeBoard },
  });

  expect(body).toMatchObject({ frames: 2 });
});

it.each<[string, (chosen: Id) => RoundSettings['area'], number]>([
  ['the visible part', () => wholeView.area, 1],
  ['one frame', (frame) => ({ type: 'frame', frame }), 1],
  ['the whole board', () => wholeBoard, 5],
])(
  'WRK-05 AK4: with %s as the area should count only frames that begin in it',
  async (_case, areaOf, frames) => {
    const board = await sharedBoard();
    const reader = await join(aylin, board);
    const inside = randomUUID();
    const frameAt = (object: Id, x: number, y: number): Operation => ({
      op: 'create',
      object,
      kind: 'frame',
      props: { ...kinds.frame.defaults(), x, y, order: 'V00000' },
    });
    await submit(reader, [
      frameAt(inside, 100, 100),
      frameAt(randomUUID(), -9_000, 100),
      frameAt(randomUUID(), 100, -9_000),
      frameAt(randomUUID(), 9_000, 100),
      frameAt(randomUUID(), 100, 9_000),
      newNote(randomUUID(), { x: 200, y: 200 }),
    ]);

    const { body } = await aylin.request('POST', `/api/boards/${board}/rounds/preview`, {
      body: { ...wholeView, area: areaOf(inside) },
    });

    expect(body).toMatchObject({ frames });
  },
);

it('WRK-04 AK10: with nobody on the board should count nobody before the start', async () => {
  const board = await sharedBoard('view');

  const { body } = await aylin.request('POST', `/api/boards/${board}/rounds/preview`, {
    body: wholeView,
  });

  expect(body).toEqual({ present: 0, cannotWrite: 0, frames: 0 });
});

it('with a frame that is gone as the area should not start a round', async () => {
  const board = await sharedBoard();

  const { status } = await aylin.request('POST', `/api/boards/${board}/rounds`, {
    body: { ...wholeView, area: { type: 'frame', frame: randomUUID() } },
  });

  expect(status).toBe(400);
});

it.each([
  ['POST', 'reveal'],
  ['POST', 'continue'],
  ['POST', 'off'],
  ['PUT', 'done'],
  ['DELETE', 'done'],
])('with %s %s for another round should leave the running one alone', async (method, action) => {
  const { board, round } = await runningRound();
  const path = `/api/boards/${board}/rounds/${randomUUID()}/${action}`;

  const { status } = await aylin.request(method, path);

  const { body } = await aylin.request('GET', `/api/boards/${board}/workshop`);
  expect(status).toBe(409);
  expect(body).toMatchObject({ round: { id: round, endsAt: null, shownAt: null } });
});

it('WRK-06 AK2: with the countdown over should not let anybody go on writing', async () => {
  const { board, round } = await runningRound();
  await aylin.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);
  // The countdown is over, but the last versions may still arrive.
  advance(5_500);

  const { status } = await aylin.request('POST', `/api/boards/${board}/rounds/${round}/continue`);

  expect(status).toBe(409);
});

it('WRK-04 AK11: with no room left should let the area grow downwards and tell everybody', async () => {
  const rect = { x: 0, y: 0, width: 300, height: 300 };
  const { round, reader, writer } = await runningRound({ area: { type: 'view', rect } });
  await save(writer, hiddenNote(round, { place: { x: 20, y: 20 } }));

  const { status, place } = await save(writer, hiddenNote(round, { place: { x: 20, y: 20 } }));

  const { state } = await reader.next(
    'workshop',
    (message) =>
      message.state.round?.area.type === 'view' && message.state.round.area.rect.height > 300,
  );
  expect(status).toBe('saved');
  expect(place?.y).toBeGreaterThanOrEqual(300);
  expect(state.round?.area).toMatchObject({ rect: { x: 0, y: 0, width: 300 } });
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

it('with a note deleted before it was ever saved should confirm it and keep nothing', async () => {
  const { round, writer } = await runningRound({ others: 'count' });
  const note = hiddenNote(round, { content: null });

  const { status } = await save(writer, note);

  const { rows } = await sql`select from hidden_note where id = ${note.id}`.execute(first.database);
  expect(status).toBe('saved');
  expect(rows).toEqual([]);
});

it('ZUG-10 AK4: with the right lowered while a note is being saved should refuse it', async () => {
  const { board, round, writer } = await runningRound({ others: 'count' });

  const { saving } = await first.database.transaction().execute(async (lock) => {
    // The note has passed everything that is asked before the lock.
    await sql`select from round where id = ${round} for update`.execute(lock);
    const running = save(writer, hiddenNote(round));
    await vi.waitUntil(async () => (await countWaiting(lock)) === 1, patience);
    await aylin.share(board, accountOf('jonas'), 'view');
    return { saving: running };
  });

  expect(await saving).toMatchObject({ status: 'forbidden' });
});

it('WRK-06 AK4: with the notes revealed while one is being saved should say that the round is over', async () => {
  const { round, writer } = await runningRound({ others: 'count' });

  const { saving } = await first.database.transaction().execute(async (lock) => {
    await sql`select from round where id = ${round} for update`.execute(lock);
    const running = save(writer, hiddenNote(round));
    await vi.waitUntil(async () => (await countWaiting(lock)) === 1, patience);
    await sql`update round set shown_at = now() where id = ${round}`.execute(lock);
    return { saving: running };
  });

  expect(await saving).toMatchObject({ status: 'round_over' });
});

it('WRK-06 AK4: with three attempts failed should reveal beside everything instead of never', async () => {
  const { board, round, reader, writer } = await runningRound();
  const note = hiddenNote(round);
  await save(writer, note);
  await sql`update round set attempts = 3 where id = ${round}`.execute(first.database);

  await reveal(board, round);

  await revealed(reader);
  const { objects } = await read(board);
  expect(objects.map(({ id, kind }) => [id, kind])).toEqual([[note.id, 'note']]);
  expect(objects[0]?.props.x).toBeGreaterThan(1_200);
});

it('with nothing changed should not repeat the numbers of the round', async () => {
  const { reader } = await runningRound({ others: 'count' });
  await reader.next('round_progress');
  const counting = vi.spyOn(first.app.get(HiddenNotes), 'progressOf');
  onTestFinished(() => {
    counting.mockRestore();
  });

  advance(5_000);

  await vi.waitUntil(() => counting.mock.settledResults[0]?.type === 'fulfilled', patience);
  const last = transaction();
  reader.send({ type: 'transactions', transactions: [last] });
  // Messages keep their order, so another number would have come before this answer.
  await reader.next('results', ({ results }) => results[0]?.transaction === last.id);
  expect(reader.of('round_progress')).toHaveLength(1);
});

it('with a late note that is too long should refuse it', async () => {
  const { board, round } = await runningRound();
  await reveal(board, round);
  await untilRevealed(round);
  const { id, place, look } = hiddenNote(round);

  const { status } = await jonas.request('POST', `/api/boards/${board}/rounds/${round}/late`, {
    body: { id, place, look, content: tooLong },
  });

  expect(status).toBe(400);
});

it('with a full board should refuse a late note', async () => {
  const { board, round, writer } = await runningRound();
  const only = hiddenNote(round);
  await save(writer, only);
  await reveal(board, round);
  await untilRevealed(round);
  advance(1_000);
  const { rows } = await sql<{ limit: number }>`
    select board_objects as limit from organization
  `.execute(first.database);
  await sql`update organization set board_objects = 1`.execute(first.database);
  onTestFinished(async () => {
    await sql`update organization set board_objects = ${rows[0]?.limit}`.execute(first.database);
  });
  const { id, place, look, content } = hiddenNote(round);

  const { status } = await jonas.request('POST', `/api/boards/${board}/rounds/${round}/late`, {
    body: { id, place, look, content },
  });

  expect(status).toBe(507);
  expect((await read(board)).objects).toMatchObject([{ id: only.id }]);
});

it('with a board nobody can see should not tell whether it has a round', async () => {
  const board = await aylin.createBoard();

  const { status } = await jonas.request('POST', `/api/boards/${board}/rounds`, {
    body: wholeView,
  });

  expect(status).toBe(404);
});
