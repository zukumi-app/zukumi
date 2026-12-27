import { randomUUID } from 'node:crypto';
import {
  boardDocumentSchema,
  boardEventPageSchema,
  kinds,
  plainText,
  problemSchema,
  voteInfoSchema,
  workshopStateSchema,
  type AgendaStep,
  type BoardObject,
  type Id,
  type Presence,
  type RoundSettings,
  type WorkshopState,
} from '@zukumi/model';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { newNote, richText, textOf, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { hiddenNote, save, startRound, wholeView } from './support/rounds.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';
import { askThread, saying } from './support/talk.ts';

const announcementMs = 5_000;
const untilRevealMs = 6_000;
const minute = 60_000;
const day = 24 * 60 * minute;
const patience = { timeout: 10_000, interval: 20 };
const center = { x: 1_234, y: -567 };
const nothing: Presence = { pointer: null, selection: [], writing: null, moving: null };
let first: TestServer;
let second: TestServer;
/** Owner of every board, moderates on the first instance. */
let aylin: Client;
/** May edit, on the second instance. */
let jonas: Client;
/** May only look. */
let emil: Client;
let opened: LiveConnection[] = [];

beforeAll(async () => {
  first = await startServer();
  second = await startServer({ databaseUrl: first.databaseUrl });
});

// Sessions end earlier than a mode that nobody turns off.
beforeEach(signInAgain);

afterEach(async () => {
  for (const { socket } of opened) socket.terminate();
  await Promise.all(opened.map(({ closed }) => closed));
  opened = [];
});

afterAll(async () => {
  await Promise.all([first.close(), second.close()]);
});

async function signInAgain(): Promise<void> {
  [aylin, jonas, emil] = await Promise.all([
    first.signIn('aylin'),
    second.signIn('jonas'),
    second.signIn('emil'),
  ]);
}

function advance(milliseconds: number): void {
  for (const server of [first, second]) server.advanceTime(milliseconds);
}

async function join(client: Client, board: Id): Promise<LiveConnection> {
  const connection = await LiveConnection.join(client, board);
  opened.push(connection);
  return connection;
}

function stateFor(client: Client, board: Id): Promise<WorkshopState> {
  return client.get(`/api/boards/${board}/workshop`, workshopStateSchema);
}

async function shownRound(settings: Partial<RoundSettings> = {}) {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await aylin.share(board, accountOf('emil'), 'view');
  const [moderating, writing] = [await join(aylin, board), await join(jonas, board)];
  return { board, round: await showAnother(board, settings), moderating, writing };
}

/** Starts a round and waits until its notes are shown. */
async function showAnother(board: Id, settings: Partial<RoundSettings> = {}): Promise<Id> {
  const { id: round } = await startRound(aylin, board, { center, ...settings });
  advance(announcementMs);
  await aylin.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);
  advance(untilRevealMs);
  await vi.waitUntil(async () => {
    const { rows } = await sql`
      select from round where id = ${round} and shown_at is not null
    `.execute(first.database);
    return rows.length === 1;
  }, patience);
  advance(1_000);
  return round;
}

function turnOff(client: Client, board: Id, round: Id) {
  return client.request('POST', `/api/boards/${board}/rounds/${round}/off`);
}

function codeOf({ body }: { readonly body: unknown }): string {
  return problemSchema.parse(body).code;
}

/** Whoever comes later proves that everything sent before would have arrived. */
async function untilSentBefore(reader: LiveConnection, client: Client, board: Id): Promise<void> {
  const late = await join(client, board);
  const { connection } = await late.next('welcome');
  await reader.next('presence', ({ joined }) =>
    joined.some((person) => person.connection === connection),
  );
}

async function addOpenNote(connection: LiveConnection): Promise<Id> {
  const note = randomUUID();
  connection.send({ type: 'transactions', transactions: [transaction(newNote(note))] });
  const { results } = await connection.next('results');
  if (results[0]?.status !== 'accepted') throw new Error('The note was refused');
  return note;
}

async function objectOn(board: Id, id: Id): Promise<BoardObject | undefined> {
  const { objects } = await aylin.get(`/api/boards/${board}/document`, boardDocumentSchema);
  return objects.find((object) => object.id === id);
}

it('WRK-04 AK12: with a round started should keep the point of the pointers for everybody, also after the reveal', async () => {
  const { board, round } = await shownRound();

  const states = [await stateFor(aylin, board), await stateFor(emil, board)];

  expect(states.map(({ incognito }) => incognito)).toMatchObject([
    { round, center },
    { round, center },
  ]);
  expect(states[0]?.round).toBeNull();
});

it('WRK-04 AK12: with the person who has started it moving on and handing over should keep the point', async () => {
  const { board, round, moderating } = await shownRound();
  const view = { center: { x: 9_000, y: 9_000 }, zoom: 1 };
  moderating.send({ type: 'presence', presence: { ...nothing, view } });

  const { status } = await aylin.request('PUT', `/api/boards/${board}/workshop/moderator`, {
    body: { person: accountOf('jonas') },
  });

  const { incognito, moderator } = await stateFor(emil, board);
  expect(status).toBe(200);
  expect(moderator).toMatchObject({ person: { id: accountOf('jonas') } });
  expect(incognito).toMatchObject({ round, center });
});

it('WRK-04 AK14: with the moderator calling everybody should still bring them there', async () => {
  const { moderating, writing } = await shownRound();
  const view = { center: { x: 7, y: 8 }, zoom: 1 };

  moderating.send({ type: 'summon', view });

  expect(await writing.next('summoned')).toMatchObject({ view });
});

it('WRK-04 AK15, WRK-06 AK5: with the notes shown should let everybody vote before the mode is off', async () => {
  const { board, writing } = await shownRound();
  const note = await addOpenNote(writing);
  const path = `/api/boards/${board}/votes`;
  const settings = { question: 'Which first?', perPerson: 3, perObject: 1, guestsMayVote: true };

  const { status, body } = await aylin.request('POST', path, {
    body: { ...settings, frame: null, durationMs: null, endsAt: null },
  });

  const { id: vote } = voteInfoSchema.parse(body);
  const given = await jonas.request('PUT', `${path}/${vote}/choices/${note}`, {
    body: { votes: 1 },
  });
  expect([status, given.status < 300]).toEqual([201, true]);
  expect((await stateFor(aylin, board)).incognito).not.toBeNull();
});

it('WRK-04 AK12: with a point outside of any board should refuse the start', async () => {
  const board = await aylin.createBoard();

  const { status } = await aylin.request('POST', `/api/boards/${board}/rounds`, {
    body: { ...wholeView, center: { x: 1e12, y: 0 } },
  });

  expect(status).toBe(400);
});

it('WRK-04 AK5: with the notes shown should still tell nobody who points, selects or writes where', async () => {
  const { board, moderating, writing } = await shownRound();
  const presence = { ...nothing, pointer: { x: 77.25, y: 1 }, selection: [randomUUID()] };

  writing.send({ type: 'presence', presence });

  await untilSentBefore(moderating, jonas, board);
  expect(JSON.stringify(moderating.messages)).not.toContain('77.25');
  expect(JSON.stringify(moderating.messages)).not.toContain(presence.selection[0]);
});

it('ZUS-12 AK4: with the laser pointer used should tell nobody until the mode is turned off', async () => {
  const { board, round, moderating, writing } = await shownRound();
  const pointing = (x: number): Presence => ({ ...nothing, pointer: { x, y: 1 }, laser: true });
  writing.send({ type: 'presence', presence: pointing(77.25) });
  await untilSentBefore(moderating, jonas, board);
  const before = JSON.stringify(moderating.messages);

  await turnOff(aylin, board, round);
  await writing.next('workshop', ({ state }) => state.incognito === null);
  writing.send({ type: 'presence', presence: pointing(88.5) });

  // Afterwards it arrives, so the test would notice it before.
  await moderating.next('presence', ({ changed }) =>
    changed.some(({ presence }) => presence.pointer?.x === 88.5 && presence.laser === true),
  );
  expect(before).not.toContain('laser');
  expect(JSON.stringify(moderating.messages)).not.toContain('77.25');
});

it('WRK-04 AK14: with the mode turned off should show the next movement and nothing from before', async () => {
  const { board, round, moderating, writing } = await shownRound();
  writing.send({ type: 'presence', presence: { ...nothing, pointer: { x: 77.25, y: 1 } } });

  const { status, body } = await turnOff(aylin, board, round);
  await writing.next('workshop', ({ state }) => state.incognito === null);
  writing.send({ type: 'presence', presence: { ...nothing, pointer: { x: 88.5, y: 1 } } });

  await moderating.next('presence', ({ changed }) =>
    changed.some(({ presence }) => presence.pointer?.x === 88.5),
  );
  expect(status).toBe(200);
  expect(workshopStateSchema.parse(body).incognito).toBeNull();
  expect(JSON.stringify(moderating.messages)).not.toContain('77.25');
});

it('WRK-04 AK16: with somebody turning it off who may moderate but does not should work, with others not', async () => {
  const { board, round } = await shownRound();

  const refused = await turnOff(emil, board, round);
  const { status } = await turnOff(jonas, board, round);

  expect([refused.status, status]).toEqual([403, 200]);
});

it('WRK-04 AK2: with the notes still hidden should not turn the mode off', async () => {
  const board = await aylin.createBoard();
  const { id: round } = await startRound(aylin, board);
  advance(announcementMs);

  const answer = await turnOff(aylin, board, round);

  expect([answer.status, codeOf(answer)]).toEqual([409, 'round_running']);
  expect((await stateFor(aylin, board)).incognito).not.toBeNull();
});

it('WRK-04 AK16: with nobody turning it off should end a day after the reveal', async () => {
  const { board } = await shownRound();
  advance(day - minute);
  await signInAgain();
  const [moderating, writing] = [await join(aylin, board), await join(jonas, board)];
  const before = (await stateFor(aylin, board)).incognito;

  advance(minute);

  await writing.next('workshop', ({ state }) => state.incognito === null);
  writing.send({ type: 'presence', presence: { ...nothing, pointer: { x: 99.5, y: 1 } } });
  await moderating.next('presence', ({ changed }) =>
    changed.some(({ presence }) => presence.pointer?.x === 99.5),
  );
  expect(before).not.toBeNull();
  expect((await stateFor(aylin, board)).incognito).toBeNull();
});

it.each<[RoundSettings['names'], string | null]>([
  ['shown', accountOf('jonas')],
  ['withheld', null],
  ['anonymous', null],
])(
  'WRK-04 AK15: with names %s and a note made after the reveal should follow the same rule',
  async (names, author) => {
    const { board, round, writing } = await shownRound({ names });

    const during = await addOpenNote(writing);
    await turnOff(aylin, board, round);
    const later = await addOpenNote(await join(jonas, board));

    expect(await objectOn(board, during)).toMatchObject({ props: { author } });
    expect(await objectOn(board, later)).toMatchObject({ props: { author: accountOf('jonas') } });
  },
);

it('WRK-05 AK3: with a shape turned into a note after an anonymous round should keep no author', async () => {
  const { board, writing } = await shownRound({ names: 'anonymous' });
  const object = randomUUID();
  const props = { ...kinds.shape.defaults(), x: 0, y: 0, order: 'V00000' };

  writing.send({
    type: 'transactions',
    transactions: [
      transaction(
        { op: 'create', object, kind: 'shape', props },
        { op: 'convert', object, kind: 'note' },
      ),
    ],
  });

  await writing.next('results');
  expect(await objectOn(board, object)).toMatchObject({ kind: 'note', props: { author: null } });
});

it('WRK-04 AK15: with the notes shown should refuse comments and reactions until the mode is off', async () => {
  const { board, round, writing } = await shownRound();
  const note = await addOpenNote(writing);
  const react = (method: string) =>
    jonas.request(
      method,
      `/api/boards/${board}/reactions/${note}`,
      method === 'PUT' ? { body: { emoji: 'heart' } } : {},
    );

  const during = [
    await askThread(jonas, board, saying('Whose?')),
    await react('PUT'),
    await react('GET'),
  ];
  await turnOff(aylin, board, round);
  const after = [
    await askThread(jonas, board, saying('Whose?')),
    await react('PUT'),
    await react('GET'),
  ];

  expect(during.map(codeOf)).toEqual(['round_running', 'round_running', 'round_running']);
  expect(after.map(({ status }) => status < 300)).toEqual([true, true, true]);
});

describe('with another round started without turning the mode off', () => {
  it('WRK-04 AK17: should tell nobody who works where, also not before it begins', async () => {
    const { board, moderating, writing } = await shownRound();
    const next = { x: 5, y: 6 };

    const { id: round } = await startRound(aylin, board, { center: next });
    writing.send({ type: 'presence', presence: { ...nothing, pointer: { x: 77.25, y: 1 } } });

    await untilSentBefore(moderating, jonas, board);
    const { incognito, serverTime } = await stateFor(jonas, board);
    expect(JSON.stringify(moderating.messages)).not.toContain('77.25');
    expect(incognito).toMatchObject({ round, center: next, endsAt: null });
    expect(Date.parse(incognito?.startsAt ?? '')).toBeLessThan(Date.parse(serverTime));
  });

  it('WRK-04 AK17: should keep new notes without an author until it begins, after an anonymous one', async () => {
    const { board, writing } = await shownRound({ names: 'anonymous' });
    await startRound(aylin, board, { names: 'shown' });

    const note = await addOpenNote(writing);

    expect(await objectOn(board, note)).toMatchObject({ props: { author: null } });
  });

  it('WRK-04 AK17: should leave the notes of the anonymous one without an author after the mode is off', async () => {
    const { board, writing } = await shownRound();
    for (const names of ['anonymous', 'shown'] as const) {
      const { id: round } = await startRound(aylin, board, { names });
      advance(announcementMs);
      await save(writing, hiddenNote(round, { content: richText(names) }));
      await aylin.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);
      await vi.waitUntil(async () => {
        advance(untilRevealMs);
        return (await stateFor(aylin, board)).round === null;
      }, patience);
    }

    const { incognito } = await stateFor(aylin, board);
    const { status } = await turnOff(aylin, board, incognito?.round ?? '');

    const { objects } = await aylin.get(`/api/boards/${board}/document`, boardDocumentSchema);
    const authors = objects.map((object) => [
      plainText(textOf(object).content),
      object.kind === 'note' ? object.props.author : undefined,
    ]);
    expect(status).toBe(200);
    expect(Object.fromEntries(authors)).toEqual({ anonymous: null, shown: accountOf('jonas') });
  });

  it('WRK-04 AK16, AK17: should turn all of them off at once', async () => {
    const { board } = await shownRound();
    const round = await showAnother(board);

    const { status } = await turnOff(aylin, board, round);

    expect(status).toBe(200);
    expect((await stateFor(aylin, board)).incognito).toBeNull();
  });
});

it('WRK-04 AK12, SVE-08 AK1: with a step that starts a round should take the point of whoever goes on and record it once', async () => {
  const board = await aylin.createBoard();
  const { center: _none, durationMs: _unlimited, ...settings } = wholeView;
  const step: AgendaStep = {
    ...{ id: randomUUID(), brief: '', frame: null, durationMs: 60_000, tools: null },
    activity: { type: 'hidden', settings },
  };
  const { version } = await stateFor(aylin, board);
  const path = `/api/boards/${board}/workshop/agenda`;
  await aylin.request('PUT', path, {
    body: { steps: [step] },
    headers: { 'if-match': `"${String(version)}"` },
  });

  const without = await aylin.request('POST', `${path}/next`, { body: { from: null } });
  const { status } = await aylin.request('POST', `${path}/next`, { body: { from: null, center } });

  expect([without.status, status]).toEqual([400, 200]);
  expect((await stateFor(aylin, board)).incognito).toMatchObject({ center });
  const { items } = await aylin.get(`/api/boards/${board}/events`, boardEventPageSchema);
  expect(items.map(({ happening }) => happening.kind)).toEqual(['round_started']);
});

it('WRK-04 AK2, SVE-08 AK1: with hidden notes written and revealed should record nothing but the start of the round', async () => {
  const { board, writing } = await shownRound();
  const { id: round } = await startRound(aylin, board);
  advance(announcementMs);
  await save(writing, hiddenNote(round));

  await aylin.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);

  await vi.waitUntil(async () => {
    advance(untilRevealMs);
    return (await stateFor(aylin, board)).round === null;
  }, patience);
  const { items } = await aylin.get(`/api/boards/${board}/events`, boardEventPageSchema);
  const others = items.filter(({ happening }) => happening.kind !== 'access_changed');
  expect(others.map(({ happening, by }) => [happening.kind, by?.id])).toEqual([
    ['round_started', accountOf('aylin')],
    ['round_started', accountOf('aylin')],
  ]);
});

/** Lays a pad, and tells how to take a note from it. */
async function padOn(moderating: LiveConnection, writing: LiveConnection, assignee: Id | null) {
  const pad = randomUUID();
  const props = { ...kinds.pad.defaults(), x: 0, y: 0, order: 'V00000', assignee };
  const lay = transaction({ op: 'create', object: pad, kind: 'pad', props });
  moderating.send({ type: 'transactions', transactions: [lay] });
  await moderating.next('results');
  const take = async () => {
    const note = randomUUID();
    const taking = transaction(newNote(note, { pad }));
    writing.send({ type: 'transactions', transactions: [taking] });
    const { results } = await writing.next('results', (message) =>
      message.results.some((result) => result.transaction === taking.id),
    );
    return { note, result: results.find((result) => result.transaction === taking.id) };
  };
  return { pad, take };
}

it.each(['shown', 'withheld'] as const)(
  'NOT-09 AK4: with names %s should give no note from a personal pad until Incognito is turned off',
  async (names) => {
    const { board, round, moderating, writing } = await shownRound({ names });
    const { take } = await padOn(moderating, writing, accountOf('jonas'));

    const during = await take();
    await turnOff(aylin, board, round);
    const afterwards = await take();

    expect(during.result).toMatchObject({ status: 'rejected', reason: 'locked_by_round' });
    expect(afterwards.result).toMatchObject({ status: 'accepted' });
  },
);

it('NOT-09 AK4, WRK-04 AK15: with a note from a shared pad after a round without names should store no pad', async () => {
  const { board, moderating, writing } = await shownRound({ names: 'withheld' });
  const { pad, take } = await padOn(moderating, writing, null);

  const { note } = await take();

  await moderating.next('entries', ({ entries }) => JSON.stringify(entries).includes(note));
  const told = moderating.of('entries').filter((each) => JSON.stringify(each).includes(note));
  expect(await objectOn(board, note)).toMatchObject({ props: { author: null, pad: null } });
  expect(JSON.stringify(told)).not.toContain(pad);
});
