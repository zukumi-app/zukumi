import { randomUUID } from 'node:crypto';
import { boardDocumentSchema, keysOf, kinds } from '@zukumi/model';
import { ownVotesSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { newNote } from './support/changes.ts';
import { createLink, joinedGuest } from './support/guests.ts';
import { accountOf } from './support/server.ts';
import {
  minute,
  server,
  aylin,
  jonas,
  mira,
  emil,
  change,
  boardWithNotes,
  startVote,
  openVote,
  give,
  ownVotes,
  close,
  stateFor,
  codeOf,
  requests,
  type RequestName,
  ask,
  setUp,
  tearDown,
} from './support/votes.ts';

async function waitingForLock(): Promise<number> {
  const { rows } = await sql`
    select from pg_stat_activity
    where datname = current_database() and wait_event_type = 'Lock'
  `.execute(server.database);
  return rows.length;
}

beforeAll(setUp);

afterAll(tearDown);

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
  const given = ownVotesSchema.parse((await give(mira, { board, vote }, note)).body);

  const { body } = await give(mira, { board, vote }, note, 0);

  expect(given).toEqual({ vote, choices: [{ object: note, votes: 1 }], left: 2, isDone: false });
  expect(body).toEqual({ vote, choices: [], left: 3, isDone: false });
});

it('ZFL-09 AK3: with a protected note should count votes for it', async () => {
  const { board, notes } = await boardWithNotes(1);
  const [note = ''] = notes;
  await change(board, { op: 'set', object: note, props: { protected: true } });
  const vote = await openVote(board);

  const given = [await give(jonas, { board, vote }, note), await give(mira, { board, vote }, note)];

  expect(given.map(({ status }) => status)).toEqual([200, 200]);
  expect((await close(board, vote)).result?.ranking).toEqual([{ object: note, votes: 2 }]);
});

it('with a repeated request should count the vote once', async () => {
  const { board, notes } = await boardWithNotes(1);
  const [note = ''] = notes;
  const vote = await openVote(board);
  await give(mira, { board, vote }, note);

  const { body } = await give(mira, { board, vote }, note);

  expect(body).toMatchObject({ left: 2 });
});

it('WRK-07 AK2: with a tab that shows old votes should answer with the current ones', async () => {
  const { board, notes } = await boardWithNotes(1);
  const [note = ''] = notes;
  const vote = await openVote(board, { perPerson: 5, perObject: 5 });
  const path = `/api/boards/${board}/votes/${vote}/choices/${note}`;
  await mira.request('PUT', path, { body: { votes: 1, before: 0 } });
  await mira.request('PUT', path, { body: { votes: 3, before: 1 } });

  const { status, body } = await mira.request('PUT', path, { body: { votes: 2, before: 1 } });

  expect(status).toBe(200);
  expect(body).toMatchObject({ choices: [{ object: note, votes: 3 }], left: 2 });
  expect(await ownVotes(mira, board, vote)).toEqual(body);
});

it.each([
  ['more votes for one note than allowed', { perPerson: 3, perObject: 1 }, 2],
  ['more votes than the person has', { perPerson: 1, perObject: 2 }, 2],
])('WRK-07 AK1: with %s should refuse them', async (...[, rules, votes]) => {
  const { board, notes } = await boardWithNotes(1);
  const vote = await openVote(board, rules);

  const answer = await give(mira, { board, vote }, notes[0] ?? '', votes);

  expect(answer.status).toBe(409);
  expect(codeOf(answer)).toBe('no_votes_left');
});

it('WRK-07 AK1: with votes given in many tabs at once should never exceed the number', async () => {
  const { board, notes } = await boardWithNotes(8);
  const vote = await openVote(board);

  const answers = await Promise.all(notes.map((note) => give(mira, { board, vote }, note)));

  const { choices, left } = await ownVotes(mira, board, vote);
  expect(answers.filter(({ status }) => status === 200)).toHaveLength(3);
  expect(answers.filter(({ status }) => status === 409)).toHaveLength(5);
  expect(choices).toHaveLength(3);
  expect(left).toBe(0);
});

it('WRK-07 AK2: with a new note voted for in another tab meanwhile should keep both votes', async () => {
  const { board, notes } = await boardWithNotes(1);
  const [note = ''] = notes;
  const newer = randomUUID();
  const vote = await openVote(board, { perPerson: 2 });

  const answer = await server.database.transaction().execute(async (transaction) => {
    const key = `${vote}/${accountOf('mira')}`;
    await sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`.execute(transaction);
    const waiting = give(mira, { board, vote }, note);
    await expect.poll(waitingForLock).toBe(1);
    await change(board, newNote(newer));
    await transaction
      .insertInto('vote_choice')
      .values({ vote_id: vote, person_id: accountOf('mira'), object_id: newer, votes: 1 })
      .execute();
    return { waiting };
  });

  expect((await answer.waiting).body).toMatchObject({ left: 0 });
  expect((await ownVotes(mira, board, vote)).choices).toHaveLength(2);
});

it('WRK-07 AK3: with an open vote should show nobody the votes of others', async () => {
  const { board, notes } = await boardWithNotes(1);
  const vote = await openVote(board);
  await give(mira, { board, vote }, notes[0] ?? '');

  const [moderator, state, list] = await Promise.all([
    ownVotes(aylin, board, vote),
    aylin.request('GET', `/api/boards/${board}/workshop`),
    aylin.request('GET', `/api/boards/${board}/votes`),
  ]);

  expect(moderator).toEqual({ vote, choices: [], left: 3, isDone: false });
  expect(JSON.stringify([state.body, list.body])).not.toContain(notes[0]);
  expect(JSON.stringify([state.body, list.body])).not.toContain(accountOf('mira'));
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
  await give(mira, { board, vote }, gone);
  await change(board, { op: 'delete', object: gone });
  const before = await ownVotes(mira, board, vote);

  const { status } = await give(mira, { board, vote }, kept);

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

  const answers = [
    await give(mira, { board, vote }, card),
    await give(mira, { board, vote }, shape),
  ];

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
    await give(mira, { board, vote }, inside),
    await give(mira, { board, vote }, notes[0] ?? ''),
  ];

  expect(answers.map(({ status }) => status)).toEqual([200, 404]);
});

it('WRK-07 AK7: with a note moved out of the frame should take votes back one by one, but give no more', async () => {
  const { board } = await boardWithNotes(0);
  const [frame, moved] = [randomUUID(), randomUUID()];
  const props = { ...kinds.frame.defaults(), x: 5_000, y: 0, order: 'V00000' };
  await change(
    board,
    { op: 'create', object: frame, kind: 'frame', props },
    newNote(moved, { x: 5_100, y: 100, parent: frame }),
  );
  const vote = await openVote(board, { frame, perObject: 3 });
  await give(mira, { board, vote }, moved, 2);
  await change(board, { op: 'set', object: moved, props: { x: 0, parent: null } });

  const more = await give(mira, { board, vote }, moved, 3);
  const fewer = await give(mira, { board, vote }, moved, 1);

  expect([more.status, fewer.status]).toEqual([404, 200]);
  expect((await ownVotes(mira, board, vote)).choices).toEqual([{ object: moved, votes: 1 }]);
});

it.each([
  ['may vote', true, 200],
  ['may not vote', false, 403],
])(
  'WRK-07 AK9: with guests who %s should answer one of them so',
  async (...[, guestsMayVote, status]) => {
    const { board, notes } = await boardWithNotes(1);
    const { token } = await createLink(aylin, board);
    const guest = await joinedGuest(server.url, token);
    const vote = await openVote(board, { guestsMayVote });

    const answer = await give(guest, { board, vote }, notes[0] ?? '');

    expect(answer.status).toBe(status);
  },
);

it('WRK-07 AK7: with an object that is no note should refuse the vote', async () => {
  const { board } = await boardWithNotes(0);
  const vote = await openVote(board);

  const { status } = await give(mira, { board, vote }, randomUUID());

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

  const { body } = await give(mira, { board, vote }, notes[0] ?? '');

  expect(body).toMatchObject({ left: 0, isDone: true });
});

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
    await ask(emil, name, { board, vote, note: notes[0] ?? '' }),
    await ask(mira, name, { board, vote, note: notes[0] ?? '' }),
  ];

  expect({ view, comment }).toEqual(expected);
});

it.each(keysOf(requests))(
  'ZUG-10 AK2: with the request "%s" and no access should answer as if there was no board',
  async (name) => {
    // Setting up every case would exceed the limit per person in one minute.
    server.advanceTime(minute);
    const board = await aylin.createBoard();
    const vote = await openVote(board);

    const status = await ask(emil, name, { board, vote, note: randomUUID() });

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

  await give(mira, { board, vote }, notes[0] ?? '');
  await close(board, vote);

  expect(await read()).toEqual(before);
});
