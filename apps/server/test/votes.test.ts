import { randomUUID } from 'node:crypto';
import {
  boardDocumentSchema,
  kinds,
  ownVotesSchema,
  problemSchema,
  voteInfoSchema,
  workshopStateSchema,
  type Id,
  type Operation,
  type OwnVotes,
  type VoteInfo,
  type VoteStart,
} from '@zukumi/model';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { Votes } from '../src/votes/votes.ts';
import { newNote, transaction } from './support/changes.ts';
import type { Answer, Client } from './support/client.ts';
import { createLink, joinedGuest } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { beginRound } from './support/running-round.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const minute = 60_000;
const day = 24 * 60 * minute;
const voteListSchema = z.object({ items: z.array(voteInfoSchema), next: z.string().nullable() });
let server: TestServer;
/** Owns the boards. */
let aylin: Client;
let jonas: Client;
/** May comment. */
let mira: Client;
/** May only view. */
let emil: Client;

beforeAll(async () => {
  server = await startServer();
  [aylin, jonas, mira, emil] = await Promise.all([
    server.signIn('aylin'),
    server.signIn('jonas'),
    server.signIn('mira'),
    server.signIn('emil'),
  ]);
});

afterAll(async () => {
  await server.close();
});

async function change(board: Id, ...operations: Operation[]): Promise<void> {
  const connection = await LiveConnection.join(aylin, board);
  connection.send({ type: 'transactions', transactions: [transaction(...operations)] });
  const { results } = await connection.next('results');
  connection.socket.terminate();
  if (results[0]?.status !== 'accepted') throw new Error('The change was refused');
}

/** A board with some notes and people with all rights. */
async function boardWithNotes(count: number): Promise<{ board: Id; notes: Id[] }> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await aylin.share(board, accountOf('mira'), 'comment');
  await aylin.share(board, accountOf('emil'), 'view');
  const notes = Array.from({ length: count }, () => randomUUID());
  if (count > 0) await change(board, ...notes.map((note) => newNote(note)));
  return { board, notes };
}

function startVote(
  board: Id,
  changes: Partial<VoteStart> = {},
  client: Client = aylin,
): Promise<Answer> {
  const settings: VoteStart = {
    question: 'Which first?',
    perPerson: 3,
    perObject: 1,
    guestsMayVote: true,
    frame: null,
    durationMs: null,
    endsAt: null,
    ...changes,
  };
  return client.request('POST', `/api/boards/${board}/votes`, { body: settings });
}

async function openVote(board: Id, changes: Partial<VoteStart> = {}): Promise<Id> {
  const { body } = await startVote(board, changes);
  return voteInfoSchema.parse(body).id;
}

function give(client: Client, board: Id, vote: Id, object: Id, votes = 1): Promise<Answer> {
  const path = `/api/boards/${board}/votes/${vote}/choices/${object}`;
  return client.request('PUT', path, { body: { votes } });
}

function ownVotes(client: Client, board: Id, vote: Id): Promise<OwnVotes> {
  return client.get(`/api/boards/${board}/votes/${vote}/own`, ownVotesSchema);
}

async function close(board: Id, vote: Id): Promise<VoteInfo> {
  const { body } = await aylin.request('POST', `/api/boards/${board}/votes/${vote}/close`);
  return voteInfoSchema.parse(body);
}

function stateFor(client: Client, board: Id) {
  return client.get(`/api/boards/${board}/workshop`, workshopStateSchema);
}

function codeOf({ body }: Answer): string {
  return problemSchema.parse(body).code;
}

it('WRK-07 AK1: with a started vote should show its rules to everybody', async () => {
  const { board } = await boardWithNotes(0);
  await openVote(board, { durationMs: 60_000, perPerson: 5, perObject: 2 });

  const { vote, moderator } = await stateFor(emil, board);

  expect(vote).toMatchObject({
    question: 'Which first?',
    perPerson: 5,
    perObject: 2,
    guestsMayVote: true,
    result: null,
  });
  expect(vote?.endsAt).not.toBeNull();
  expect(moderator?.person.id).toBe(accountOf('aylin'));
});

it('WRK-01 AK4: with a moderator on the board should let nobody else start a vote', async () => {
  const { board } = await boardWithNotes(0);
  await close(board, await openVote(board));

  const answer = await startVote(board, {}, jonas);

  expect([answer.status, codeOf(answer)]).toEqual([403, 'forbidden']);
  expect((await stateFor(emil, board)).moderator?.person.id).toBe(accountOf('aylin'));
});

it('WRK-01 AK4: with a vote open should let nobody close it but whoever has control', async () => {
  const { board } = await boardWithNotes(0);
  const vote = await openVote(board);

  const answer = await jonas.request('POST', `/api/boards/${board}/votes/${vote}/close`);

  expect([answer.status, codeOf(answer)]).toEqual([403, 'forbidden']);
  expect((await stateFor(emil, board)).vote?.result).toBeNull();
});

it('WRK-07 AK2: with a vote taken back should have it left again', async () => {
  const { board, notes } = await boardWithNotes(1);
  const [note = ''] = notes;
  const vote = await openVote(board);
  const given = ownVotesSchema.parse((await give(mira, board, vote, note)).body);

  const { body } = await give(mira, board, vote, note, 0);

  expect(given).toEqual({ vote, choices: [{ object: note, votes: 1 }], left: 2, isDone: false });
  expect(body).toEqual({ vote, choices: [], left: 3, isDone: false });
});

it('ZFL-09 AK3: with a protected note should count votes for it', async () => {
  const { board, notes } = await boardWithNotes(1);
  const [note = ''] = notes;
  await change(board, { op: 'set', object: note, props: { protected: true } });
  const vote = await openVote(board);

  const given = [await give(jonas, board, vote, note), await give(mira, board, vote, note)];

  expect(given.map(({ status }) => status)).toEqual([200, 200]);
  expect((await close(board, vote)).result?.ranking).toEqual([{ object: note, votes: 2 }]);
});

it('with a repeated request should count the vote once', async () => {
  const { board, notes } = await boardWithNotes(1);
  const [note = ''] = notes;
  const vote = await openVote(board);
  await give(mira, board, vote, note);

  const { body } = await give(mira, board, vote, note);

  expect(body).toMatchObject({ left: 2 });
});

it.each([
  ['more votes for one note than allowed', { perPerson: 3, perObject: 1 }, 2],
  ['more votes than the person has', { perPerson: 1, perObject: 2 }, 2],
])('WRK-07 AK1: with %s should refuse them', async (_case, rules, votes) => {
  const { board, notes } = await boardWithNotes(1);
  const vote = await openVote(board, rules);

  const answer = await give(mira, board, vote, notes[0] ?? '', votes);

  expect(answer.status).toBe(409);
  expect(codeOf(answer)).toBe('no_votes_left');
});

it('WRK-07 AK1: with votes given in many tabs at once should never exceed the number', async () => {
  const { board, notes } = await boardWithNotes(8);
  const vote = await openVote(board);

  const answers = await Promise.all(notes.map((note) => give(mira, board, vote, note)));

  const { choices, left } = await ownVotes(mira, board, vote);
  expect(answers.filter(({ status }) => status === 200)).toHaveLength(3);
  expect(answers.filter(({ status }) => status === 409)).toHaveLength(5);
  expect(choices).toHaveLength(3);
  expect(left).toBe(0);
});

it('WRK-07 AK3: with an open vote should show nobody the votes of others', async () => {
  const { board, notes } = await boardWithNotes(1);
  const vote = await openVote(board);
  await give(mira, board, vote, notes[0] ?? '');

  const [moderator, state, list] = await Promise.all([
    ownVotes(aylin, board, vote),
    aylin.request('GET', `/api/boards/${board}/workshop`),
    aylin.request('GET', `/api/boards/${board}/votes`),
  ]);

  expect(moderator).toEqual({ vote, choices: [], left: 3, isDone: false });
  expect(JSON.stringify([state.body, list.body])).not.toContain(notes[0]);
  expect(JSON.stringify([state.body, list.body])).not.toContain(accountOf('mira'));
});

it('WRK-07 AK4: with the vote closed should show the ranking and forget who has voted', async () => {
  const { board, notes } = await boardWithNotes(3);
  const [first = '', second = ''] = notes;
  const vote = await openVote(board);
  await give(mira, board, vote, first);
  await give(jonas, board, vote, first);
  await give(jonas, board, vote, second);
  await aylin.request('PUT', `/api/boards/${board}/votes/${vote}/done`);

  const { result } = await close(board, vote);

  const stored = await Promise.all(
    (['vote_choice', 'vote_done'] as const).map((table) =>
      server.database.selectFrom(table).select('person_id').where('vote_id', '=', vote).execute(),
    ),
  );
  expect(result).toEqual({
    ranking: [
      { object: first, votes: 2 },
      { object: second, votes: 1 },
    ],
    voters: 2,
  });
  expect((await stateFor(emil, board)).vote?.result).toEqual(result);
  expect(stored).toEqual([[], []]);
});

it('WRK-07 AK4: with a note deleted afterwards should leave it out of the ranking', async () => {
  const { board, notes } = await boardWithNotes(2);
  const [kept = '', gone = ''] = notes;
  const vote = await openVote(board);
  await give(mira, board, vote, kept);
  await give(mira, board, vote, gone);
  await close(board, vote);

  await change(board, { op: 'delete', object: gone });

  const { items } = await emil.get(`/api/boards/${board}/votes`, voteListSchema);
  expect(items[0]?.result?.ranking).toEqual([{ object: kept, votes: 1 }]);
});

it('WRK-07 AK6: with a second vote should keep the result of the first', async () => {
  const { board, notes } = await boardWithNotes(1);
  const first = await openVote(board);
  await give(mira, board, first, notes[0] ?? '');
  await close(board, first);
  server.advanceTime(1);

  const second = await openVote(board, { question: 'And now?' });

  const { items } = await emil.get(`/api/boards/${board}/votes`, voteListSchema);
  expect(items.map(({ id }) => id)).toEqual([second, first]);
  expect(items.map(({ result }) => result?.voters)).toEqual([undefined, 1]);
  expect((await stateFor(emil, board)).vote?.id).toBe(second);
});

it('with more votes than fit on a page should list every one once', async () => {
  const { board } = await boardWithNotes(0);
  const ids = Array.from({ length: 101 }, () => randomUUID());
  await server.database
    .insertInto('vote')
    .values(
      ids.map((id, index) => ({
        id,
        board_id: board,
        question: 'Earlier?',
        per_person: 1,
        per_object: 1,
        guests_may_vote: true,
        // Two of them have started at the same moment, one on each page.
        started_at: new Date(Date.UTC(2026, 0, 1, 0, Math.max(1, index))),
        closed_at: new Date(Date.UTC(2026, 0, 2)),
        result: JSON.stringify({ ranking: [], voters: 0 }),
      })),
    )
    .execute();
  const page = (cursor: string) => emil.get(`/api/boards/${board}/votes${cursor}`, voteListSchema);
  const first = await page('');

  const second = await page(`?cursor=${first.next ?? ''}`);

  expect(first.items).toHaveLength(100);
  expect(second.next).toBeNull();
  expect([...first.items, ...second.items].map(({ id }) => id).toSorted()).toEqual(ids.toSorted());
});

it('with a vote still open should refuse to start another one', async () => {
  const { board } = await boardWithNotes(0);
  await openVote(board);

  const answer = await startVote(board);

  expect(answer.status).toBe(409);
  expect(codeOf(answer)).toBe('vote_running');
});

it('WRK-07 AK7: with a note deleted should give its votes back', async () => {
  const { board, notes } = await boardWithNotes(2);
  const [gone = '', kept = ''] = notes;
  const vote = await openVote(board, { perPerson: 1 });
  await give(mira, board, vote, gone);
  await change(board, { op: 'delete', object: gone });
  const before = await ownVotes(mira, board, vote);

  const { status } = await give(mira, board, vote, kept);

  await change(board, { op: 'restore', object: gone });
  expect(before).toEqual({ vote, choices: [], left: 1, isDone: false });
  expect(status).toBe(200);
  expect((await close(board, vote)).result).toEqual({
    ranking: [{ object: kept, votes: 1 }],
    voters: 1,
  });
});

it('WRK-07 AK7: with a card should count votes for it, but not for a shape beside it', async () => {
  const { board } = await boardWithNotes(0);
  const [card, shape] = [randomUUID(), randomUUID()];
  const place = { x: 0, y: 0, order: 'V00001' };
  await change(
    board,
    { op: 'create', object: card, kind: 'card', props: { ...kinds.card.defaults(), ...place } },
    { op: 'create', object: shape, kind: 'shape', props: { ...kinds.shape.defaults(), ...place } },
  );
  const vote = await openVote(board);

  const answers = [await give(mira, board, vote, card), await give(mira, board, vote, shape)];

  expect(answers.map(({ status }) => status)).toEqual([200, 404]);
  expect((await close(board, vote)).result?.ranking).toEqual([{ object: card, votes: 1 }]);
});

it('WRK-07 AK1: with a frame as the area should count votes for what is in it only', async () => {
  const { board, notes } = await boardWithNotes(1);
  const [frame, inside] = [randomUUID(), randomUUID()];
  const props = { ...kinds.frame.defaults(), x: 5_000, y: 0, order: 'V00000' };
  await change(
    board,
    { op: 'create', object: frame, kind: 'frame', props },
    newNote(inside, { x: 5_100, y: 100, parent: frame }),
  );
  const vote = await openVote(board, { frame });

  const answers = [
    await give(mira, board, vote, inside),
    await give(mira, board, vote, notes[0] ?? ''),
  ];

  expect(answers.map(({ status }) => status)).toEqual([200, 404]);
});

it.each([
  ['may vote', true, 200],
  ['may not vote', false, 403],
])(
  'WRK-07 AK9: with guests who %s should answer one of them so',
  async (_case, guestsMayVote, status) => {
    const { board, notes } = await boardWithNotes(1);
    const { token } = await createLink(aylin, board);
    const guest = await joinedGuest(server.url, token);
    const vote = await openVote(board, { guestsMayVote });

    const answer = await give(guest, board, vote, notes[0] ?? '');

    expect(answer.status).toBe(status);
  },
);

it('WRK-07 AK7: with an object that is no note should refuse the vote', async () => {
  const { board } = await boardWithNotes(0);
  const vote = await openVote(board);

  const { status } = await give(mira, board, vote, randomUUID());

  expect(status).toBe(404);
});

it('WRK-07 AK7: with "done" should say so until it is taken back', async () => {
  const { board } = await boardWithNotes(0);
  const vote = await openVote(board);
  const path = `/api/boards/${board}/votes/${vote}/done`;
  const reported = await mira.request('PUT', path);

  const withdrawn = await mira.request('DELETE', path);

  expect(reported.body).toMatchObject({ isDone: true });
  expect(withdrawn.body).toMatchObject({ isDone: false });
});

it('WRK-07 AK7: with all votes given should be done', async () => {
  const { board, notes } = await boardWithNotes(1);
  const vote = await openVote(board, { perPerson: 1 });

  const { body } = await give(mira, board, vote, notes[0] ?? '');

  expect(body).toMatchObject({ left: 0, isDone: true });
});

it('with votes arriving while the vote closes should count them or refuse them', async () => {
  const { board, notes } = await boardWithNotes(3);
  const vote = await openVote(board);
  const voters = [mira, jonas, aylin].flatMap((client) =>
    notes.map((note) => () => give(client, board, vote, note)),
  );

  const [closed, ...answers] = await Promise.all([
    close(board, vote),
    ...voters.map((send) => send()),
  ]);

  const counted = closed.result?.ranking.reduce((sum, { votes }) => sum + votes, 0);
  const accepted = answers.filter(({ status }) => status === 200);
  const refused = answers.filter(({ status }) => status !== 200);
  expect(counted).toBe(accepted.length);
  expect(refused.map(codeOf)).toEqual(refused.map(() => 'vote_over'));
});

it('with the time up should refuse votes, also before the vote is closed', async () => {
  const { board, notes } = await boardWithNotes(1);
  const vote = await openVote(board, { durationMs: 10_000 });
  server.advanceTime(10_001);

  const answer = await give(mira, board, vote, notes[0] ?? '');

  expect(codeOf(answer)).toBe('vote_over');
});

it.each([
  ['a duration', { durationMs: 60_000 }, 60_001],
  ['an end some days ahead', { endsAt: new Date(Date.now() + 13 * day).toISOString() }, 14 * day],
  ['no end', {}, day + 1],
])('WRK-07 AK10: with %s should close by itself, once', async (_case, time, later) => {
  const { board } = await boardWithNotes(0);
  await openVote(board, time);
  const instances = [
    await startServer({ databaseUrl: server.databaseUrl }),
    await startServer({ databaseUrl: server.databaseUrl }),
  ];
  // The clock here is some seconds ahead already.
  for (const instance of instances) instance.advanceTime(later + 60_000);

  const closed = await Promise.all(instances.map(({ app }) => app.get(Votes).closeOver(board)));

  await Promise.all(instances.map((instance) => instance.close()));
  expect(closed.toSorted()).toEqual([false, true]);
  expect((await stateFor(emil, board)).vote?.result).toEqual({ ranking: [], voters: 0 });
});

it('with time left should not close by itself', async () => {
  const { board } = await boardWithNotes(0);
  await openVote(board, { durationMs: 60_000 });

  const closed = await server.app.get(Votes).closeOver(board);

  expect(closed).toBe(false);
});

it.each([
  ['fourteen days ahead', 14 * day - 60_000, 201],
  ['further ahead', 15 * day, 400],
  ['in the past', -60_000, 400],
])('WRK-07 AK10: with an end %s should answer %s', async (_case, ahead, status) => {
  const { board } = await boardWithNotes(0);

  // The clock of the server may be some seconds ahead.
  const answer = await startVote(board, { endsAt: new Date(Date.now() + ahead).toISOString() });

  expect(answer.status).toBe(status);
});

it('WRK-03 AK1: with no timer should change the time of the vote', async () => {
  const { board } = await boardWithNotes(0);
  await openVote(board, { durationMs: 60_000 });

  await aylin.request('POST', `/api/boards/${board}/workshop/time`, { body: { change: 'pause' } });

  const { vote, timer } = await stateFor(emil, board);
  expect(vote).toMatchObject({ endsAt: null, result: null });
  expect(vote?.remainingMs).toBeGreaterThan(50_000);
  expect(timer).toBeNull();
});

it('WRK-07 AK10: with a timer besides a long vote should change the timer only', async () => {
  const { board } = await boardWithNotes(0);
  const endsAt = new Date(Date.now() + 3 * day).toISOString();
  await openVote(board, { endsAt });
  await aylin.request('PUT', `/api/boards/${board}/workshop/timer`, {
    body: { durationMs: 60_000 },
  });

  await aylin.request('POST', `/api/boards/${board}/workshop/time`, { body: { change: 'end' } });

  expect((await stateFor(emil, board)).vote).toMatchObject({ endsAt, result: null });
});

it('with a round running should not start a vote', async () => {
  const { board } = await boardWithNotes(0);
  await beginRound(server, board);

  const answer = await startVote(board);

  expect([answer.status, codeOf(answer)]).toEqual([409, 'round_running']);
  expect((await stateFor(emil, board)).vote).toBeNull();
});

it('with a round begun during a vote should let nobody vote meanwhile', async () => {
  const { board, notes } = await boardWithNotes(1);
  const vote = await openVote(board);
  await beginRound(server, board);

  const answer = await give(jonas, board, vote, notes[0] ?? '');

  expect([answer.status, codeOf(answer)]).toEqual([409, 'round_running']);
  expect((await ownVotes(jonas, board, vote)).choices).toEqual([]);
});

it('WRK-02 AK3: with a vote as a step should open and close it with the agenda', async () => {
  const { board, notes } = await boardWithNotes(1);
  const step = {
    id: randomUUID(),
    brief: 'Vote',
    frame: null,
    durationMs: 60_000,
    tools: null,
    activity: {
      type: 'vote',
      settings: { question: 'Which first?', perPerson: 3, perObject: 1, guestsMayVote: true },
    },
  };
  const next = (from: Id | null) =>
    aylin.request('POST', `/api/boards/${board}/workshop/agenda/next`, { body: { from } });
  await aylin.request('PUT', `/api/boards/${board}/workshop/agenda`, {
    headers: { 'if-match': '"0"' },
    body: { steps: [step] },
  });
  await next(null);
  const { vote: open } = await stateFor(emil, board);
  await give(mira, board, open?.id ?? '', notes[0] ?? '');

  await next(step.id);

  const { vote: closed } = await stateFor(emil, board);
  expect(open).toMatchObject({ question: 'Which first?', result: null });
  expect(closed).toMatchObject({ id: open?.id, result: { voters: 1 } });
});

const requests = {
  list: ['GET', '', undefined],
  start: [
    'POST',
    '',
    {
      question: 'Mine?',
      perPerson: 1,
      perObject: 1,
      guestsMayVote: true,
      frame: null,
      durationMs: null,
      endsAt: null,
    },
  ],
  own: ['GET', '/{vote}/own', undefined],
  choose: ['PUT', '/{vote}/choices/{note}', { votes: 1 }],
  done: ['PUT', '/{vote}/done', undefined],
  'not done': ['DELETE', '/{vote}/done', undefined],
  close: ['POST', '/{vote}/close', undefined],
} as const;
type RequestName = keyof typeof requests;

async function ask(client: Client, name: RequestName, board: Id, vote: Id, note: Id) {
  const [method, path, body] = requests[name];
  const target = path.replace('{vote}', vote).replace('{note}', note);
  const { status } = await client.request(method, `/api/boards/${board}/votes${target}`, {
    ...(body !== undefined && { body }),
  });
  return status;
}

it.each<[RequestName, { view: number; comment: number }]>([
  ['list', { view: 200, comment: 200 }],
  ['start', { view: 403, comment: 403 }],
  ['own', { view: 403, comment: 200 }],
  ['choose', { view: 403, comment: 200 }],
  ['done', { view: 403, comment: 200 }],
  ['not done', { view: 403, comment: 200 }],
  ['close', { view: 403, comment: 403 }],
])('ZUG-11 AK1: with the request "%s" should answer by right', async (name, expected) => {
  // Setting up every case would exceed the limit per person in one minute.
  server.advanceTime(minute);
  const { board, notes } = await boardWithNotes(1);
  const vote = await openVote(board);

  const [view, comment] = [
    await ask(emil, name, board, vote, notes[0] ?? ''),
    await ask(mira, name, board, vote, notes[0] ?? ''),
  ];

  expect({ view, comment }).toEqual(expected);
});

it.each(Object.keys(requests) as RequestName[])(
  'ZUG-10 AK2: with the request "%s" and no access should answer as if there was no board',
  async (name) => {
    // Setting up every case would exceed the limit per person in one minute.
    server.advanceTime(minute);
    const board = await aylin.createBoard();
    const vote = await openVote(board);

    const status = await ask(emil, name, board, vote, randomUUID());

    expect(status).toBe(404);
  },
);

it('with a vote of another board should not find it', async () => {
  const [{ board }, other] = await Promise.all([boardWithNotes(0), boardWithNotes(0)]);
  const vote = await openVote(other.board);

  const { status } = await mira.request('GET', `/api/boards/${board}/votes/${vote}/own`);

  expect(status).toBe(404);
});

it('with votes given should not touch the document of the board', async () => {
  const { board, notes } = await boardWithNotes(1);
  const read = () => emil.get(`/api/boards/${board}/document`, boardDocumentSchema);
  const before = await read();
  const vote = await openVote(board);

  await give(mira, board, vote, notes[0] ?? '');
  await close(board, vote);

  expect(await read()).toEqual(before);
});
