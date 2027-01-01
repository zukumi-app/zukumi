import { createHash, createHmac, randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { readingMs } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newNote, transaction } from '../test/support/changes.ts';
import { LiveConnection } from '../test/support/live.ts';
import { hiddenNote, startRound } from '../test/support/rounds.ts';
import { accountOf, signIn } from '../test/support/server.ts';
import { Scene, writingPerson } from './support/scene.ts';
import { beginLog, everythingStored, formsOf, logSince } from './support/storage.ts';
import { sent, WrittenTable } from './support/tables.ts';

const text = 'Quorvex blimsaat trundelpfiff';
const place = { x: 100, y: 100 };
const person = accountOf(writingPerson);
let scene: Scene;

beforeEach(async () => {
  scene = await Scene.create();
});

afterEach(async () => {
  await scene.close();
});

async function databaseTime(): Promise<number> {
  const { rows } = await sql<{ now: Date }>`select now()`.execute(scene.database);
  return rows[0]?.now.getTime() ?? 0;
}

async function writeNote(): Promise<Id> {
  const writer = await scene.startRound({ names: 'anonymous', others: 'count', where: 'board' });
  const note = writer.newNote(place);
  await note.write(text);
  return note.id;
}

/** Everything the database could use to recognise the session of the person. */
async function sessionKeys(): Promise<Buffer[]> {
  const rows = await scene.database
    .selectFrom('session')
    .select('token_hash')
    .where('account_id', '=', person)
    .execute();
  return [...rows.map((row) => row.token_hash), ...formsOf(person)];
}

it('WRK-05 AK2: with a hidden note should store it without person, session or time', async () => {
  const note = await writeNote();

  const rows = (await everythingStored(scene.database)).filter((row) => row.text.includes(note));

  const keys = (await sessionKeys()).flatMap((key) => [key.toString('hex'), person]);
  expect(rows.map(({ table }) => table)).toEqual(['hidden_note']);
  expect(rows.flatMap((row) => keys.filter((key) => row.text.includes(key)))).toEqual([]);
  expect(rows.map((row) => /\d{4}-\d{2}-\d{2}[ T]\d{2}:/.exec(row.text))).toEqual([null]);
});

it('WRK-05 AK2: with everything stored about a session should not lead to its notes', async () => {
  await writeNote();

  const { rows } = await sql<{ owner: Buffer; round: Id }>`
    select owner, round_id as round from hidden_note
  `.execute(scene.database);

  const [{ owner, round } = { owner: Buffer.alloc(0), round: '' }] = rows;
  const guesses = (await sessionKeys()).flatMap((key) =>
    [round, ...formsOf(round)].flatMap((message) => [
      createHmac('sha256', key).update(message).digest(),
      createHash('sha256').update(key).update(message).digest(),
    ]),
  );
  expect(owner).toHaveLength(32);
  expect(guesses.some((guess) => guess.equals(owner))).toBe(false);
});

it('WRK-05 AK2: with a hidden note saved should not name the person in the log of the database', async () => {
  const writer = await scene.startRound({ names: 'anonymous', others: 'count', where: 'board' });
  const start = await beginLog(scene.database);
  await writer.newNote(place).write(text);

  const log = await logSince(scene.database, start);

  const keys = [...(await sessionKeys()), Buffer.from(person)];
  expect(log.includes(text.slice(0, 8))).toBe(true);
  expect(keys.filter((key) => log.includes(key))).toEqual([]);
});

it('WRK-05 AK2, AK3: with the round revealed should keep neither the old id nor a person', async () => {
  const note = await writeNote();

  await scene.reveal();

  const stored = await everythingStored(scene.database);
  const withText = stored.filter((row) => row.text.includes(text));
  expect(stored.filter((row) => row.text.includes(note))).toEqual([]);
  expect(withText.map(({ table }) => table)).toEqual(['board_entry']);
  expect(withText.filter((row) => row.text.includes(person))).toEqual([]);
});

it('OBJ-15 AK3: with a note changed and converted by whoever wrote it, after Incognito, should not store who that was', async () => {
  await writeNote();
  await scene.reveal();
  await scene.untilIncognitoEnds();
  const note = await scene.revealedNote();
  const writing = await LiveConnection.join(
    await signIn(scene.owner.url, writingPerson),
    scene.board,
  );

  writing.send({
    type: 'transactions',
    transactions: [
      transaction({ op: 'set', object: note, props: { x: 300 } }),
      transaction({ op: 'convert', object: note, kind: 'card' }),
      transaction({ op: 'set', object: note, props: { x: 400 } }),
    ],
  });

  const { results } = await writing.next('results', (message) => message.results.length === 3);
  writing.socket.terminate();
  await writing.closed;
  const rows = (await everythingStored(scene.database)).filter(({ text: row }) =>
    row.includes(note),
  );
  expect(results.map((result) => result.status)).toEqual(['accepted', 'accepted', 'accepted']);
  expect(rows.map(({ table }) => table)).toContain('object_info');
  expect(rows.filter(({ text: row }) => row.includes(person))).toEqual([]);
});

it('WRK-04 AK15, OBJ-15 AK3: with a note from the time after the reveal arriving after Incognito should not store who has made it', async () => {
  await writeNote();
  await scene.reveal();
  await scene.untilIncognitoEnds();
  const note = randomUUID();
  const writing = await LiveConnection.join(
    await signIn(scene.owner.url, writingPerson),
    scene.board,
  );
  const made = transaction(newNote(note));
  const moved = transaction({ op: 'set', object: note, props: { x: 300 } });

  writing.send({
    type: 'transactions',
    transactions: [{ ...made, unnamedBy: scene.round }, moved],
  });

  const { results } = await writing.next('results', (message) => message.results.length === 2);
  writing.socket.terminate();
  await writing.closed;
  const rows = (await everythingStored(scene.database)).filter(({ text: row }) =>
    row.includes(note),
  );
  expect(results.map((result) => result.status)).toEqual(['accepted', 'accepted']);
  expect(rows.map(({ table }) => table)).toContain('object_info');
  expect(rows.filter(({ text: row }) => row.includes(person))).toEqual([]);
});

it('WRK-04 AK17, OBJ-15 AK3: with a note made shortly before the next round begins should not store who has made it', async () => {
  await writeNote();
  const shownAt = await scene.reveal();
  await vi.waitUntil(async () => (await databaseTime()) > shownAt, 10_000);
  await startRound(scene.owner, scene.board, { names: 'anonymous' });
  await vi.waitUntil(async () => (await databaseTime()) > shownAt + readingMs, 10_000);
  const note = randomUUID();
  const writing = await LiveConnection.join(
    await signIn(scene.owner.url, writingPerson),
    scene.board,
  );

  writing.send({ type: 'transactions', transactions: [transaction(newNote(note))] });

  const { results } = await writing.next('results');
  writing.socket.terminate();
  await writing.closed;
  const rows = (await everythingStored(scene.database)).filter(({ text: row }) =>
    row.includes(note),
  );
  expect(results.map((result) => result.status)).toEqual(['accepted']);
  expect(rows.map(({ table }) => table)).toContain('board_entry');
  expect(rows.filter(({ text: row }) => row.includes(person))).toEqual([]);
});

it('WRK-05 AK2, WRK-06 AK4: with a hidden note arriving after Incognito should not store who has written it', async () => {
  await writeNote();
  await scene.reveal();
  await scene.untilIncognitoEnds();
  const { id, place: at, look, content } = hiddenNote(scene.round);
  const client = await signIn(scene.owner.url, writingPerson);

  const { status } = await client.request(
    'POST',
    `/api/boards/${scene.board}/rounds/${scene.round}/late`,
    { body: { id, place: at, look, content } },
  );

  const rows = (await everythingStored(scene.database)).filter(({ text: row }) => row.includes(id));
  expect(status).toBe(204);
  expect(rows.map(({ table }) => table)).toContain('board_entry');
  expect(rows.filter(({ text: row }) => row.includes(person))).toEqual([]);
});

it('WRK-04 AK15, OBJ-15 AK3: with a table made, written and formatted during Incognito should tell and store nobody who has done it', async () => {
  await scene.startRound({ names: 'anonymous', others: 'count', where: 'board' });
  const table = new WrittenTable(2, 2, text);
  const writing = await LiveConnection.join(
    await signIn(scene.owner.url, writingPerson),
    scene.board,
  );
  const [row = ''] = table.rows;
  const [column = ''] = table.columns;
  const changes = [
    table.create({ x: 3_000, y: 3_000, order: scene.nextOrder() }),
    table.format(row),
    table.widen(column),
    table.set({ [`rows/${row}`]: null }),
  ].map(sent);

  writing.send({ type: 'transactions', transactions: changes });

  const { results } = await writing.next('results', (message) => message.results.length === 4);
  const isAboutTable = (told: string): boolean => told.includes(table.id);
  await vi.waitUntil(
    () =>
      scene.observers.every(({ heard }) =>
        heard.some(({ channel, text: told }) => channel === 'entries' && isAboutTable(told)),
      ),
    10_000,
  );
  writing.socket.terminate();
  await writing.closed;
  const stored = await everythingStored(scene.database);
  const rows = stored.filter(({ text: each }) => isAboutTable(each));
  const told = scene.heard.filter(({ text: each }) => isAboutTable(each));
  expect(results.map(({ status }) => status)).toEqual(changes.map(() => 'accepted'));
  expect(rows.map(({ table: name }) => name)).toContain('object_info');
  expect(rows.filter(({ text: each }) => each.includes(person))).toEqual([]);
  expect(told.filter(({ text: each }) => each.includes(person))).toEqual([]);
});

it('WRK-04 AK15, OBJ-15 AK3: with a table from the time after the reveal arriving after Incognito and changed later should not store who that was', async () => {
  await writeNote();
  await scene.reveal();
  await scene.untilIncognitoEnds();
  const table = new WrittenTable(2, 2, text);
  const [row = ''] = table.rows;
  const [column = ''] = table.columns;
  const writing = await LiveConnection.join(
    await signIn(scene.owner.url, writingPerson),
    scene.board,
  );
  const made = sent(table.create({ x: 3_000, y: 3_000, order: scene.nextOrder() }));
  const later = [table.format(row), table.widen(column), table.set({ [`rows/${row}`]: null })].map(
    sent,
  );

  writing.send({
    type: 'transactions',
    transactions: [{ ...made, unnamedBy: scene.round }, ...later],
  });

  const { results } = await writing.next('results', (message) => message.results.length === 4);
  writing.socket.terminate();
  await writing.closed;
  const rows = (await everythingStored(scene.database)).filter(({ text: each }) =>
    each.includes(table.id),
  );
  expect(results.map(({ status }) => status)).toEqual([made, ...later].map(() => 'accepted'));
  expect(rows.map(({ table: name }) => name)).toContain('object_info');
  expect(rows.filter(({ text: each }) => each.includes(person))).toEqual([]);
});
