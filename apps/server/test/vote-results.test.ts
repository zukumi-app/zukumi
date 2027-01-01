import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import { BoardAccess } from '../src/access/board-access.ts';
import { DATABASE } from '../src/tokens.ts';
import type { Database } from '../src/database/database.ts';
import { Documents } from '../src/document/documents.ts';
import { copyVoteResults } from '../src/votes/copy-results.ts';
import { Votes } from '../src/votes/votes.ts';
import { beginRound } from './support/running-round.ts';
import { accountOf, startServer } from './support/server.ts';
import {
  day,
  minute,
  voteListSchema,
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
  setUp,
  tearDown,
} from './support/votes.ts';

beforeAll(setUp);

afterAll(tearDown);

it('WRK-07 AK4: with the vote closed should show the ranking and forget who has voted', async () => {
  const { board, notes } = await boardWithNotes(3);
  const [first = '', second = ''] = notes;
  const vote = await openVote(board);
  await give(mira, { board, vote }, first);
  await give(jonas, { board, vote }, first);
  await give(jonas, { board, vote }, second);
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
  await give(mira, { board, vote }, kept);
  await give(mira, { board, vote }, gone);
  await close(board, vote);

  await change(board, { op: 'delete', object: gone });

  const { items } = await emil.get(`/api/boards/${board}/votes`, voteListSchema);
  expect(items[0]?.result?.ranking).toEqual([{ object: kept, votes: 1 }]);
});

it('WRK-07 AK6: with a second vote should keep the result of the first', async () => {
  const { board, notes } = await boardWithNotes(1);
  const first = await openVote(board);
  await give(mira, { board, vote: first }, notes[0] ?? '');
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

it('with votes arriving while the vote closes should count them or refuse them', async () => {
  const { board, notes } = await boardWithNotes(3);
  const vote = await openVote(board);
  const voters = [mira, jonas, aylin].flatMap((client) =>
    notes.map((note) => () => give(client, { board, vote }, note)),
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

  const answer = await give(mira, { board, vote }, notes[0] ?? '');

  expect(codeOf(answer)).toBe('vote_over');
});

it.each([
  ['a duration', { durationMs: 60_000 }, 60_001],
  ['an end some days ahead', { endsAt: new Date(Date.now() + 13 * day).toISOString() }, 14 * day],
  ['no end', {}, day + 1],
])('WRK-07 AK10: with %s should close by itself, once', async (...[, time, later]) => {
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
  expect(closed.toSorted((a, b) => Number(a) - Number(b))).toEqual([false, true]);
  expect((await stateFor(emil, board)).vote?.result).toEqual({ ranking: [], voters: 0 });
});

it('with time left should not close by itself', async () => {
  const { board } = await boardWithNotes(0);
  await openVote(board, { durationMs: 60_000 });

  const closed = await server.app.get(Votes).closeOver(board);

  expect(closed).toBe(false);
});

it('WRK-07 AK10: with a long vote paused after more than a day should stay open and go on', async () => {
  const { board, notes } = await boardWithNotes(1);
  const own = await startServer({ databaseUrl: server.databaseUrl });
  const vote = await openVote(board, { endsAt: new Date(Date.now() + 5 * day).toISOString() });
  own.advanceTime(2 * day);
  const moderator = await own.signIn('aylin');
  const changeTime = (step: string) =>
    moderator.request('POST', `/api/boards/${board}/workshop/time`, { body: { change: step } });
  await changeTime('pause');

  const closed = await own.app.get(Votes).closeOver(board);

  const given = await give(moderator, { board, vote }, notes[0] ?? '');
  await changeTime('resume');
  const { vote: resumed } = await stateFor(moderator, board);
  await own.close();
  expect([closed, given.status]).toEqual([false, 200]);
  expect(resumed?.result).toBeNull();
  expect(resumed?.endsAt).not.toBeNull();
});

it('WRK-07 AK10: with a vote paused for good should close when no vote may last any longer', async () => {
  const { board } = await boardWithNotes(0);
  await openVote(board, { endsAt: new Date(Date.now() + 5 * day).toISOString() });
  await aylin.request('POST', `/api/boards/${board}/workshop/time`, { body: { change: 'pause' } });
  const later = await startServer({ databaseUrl: server.databaseUrl });
  later.advanceTime(15 * day + minute);
  const votes = later.app.get(Votes);
  const overdue = await votes.overdue(new Date(Date.now() + 15 * day + minute));

  const closed = await votes.closeOver(board);

  await later.close();
  expect(overdue).toContain(board);
  expect(closed).toBe(true);
});

it.each([
  ['fourteen days ahead', 14 * day - 60_000, 201],
  ['further ahead', 15 * day, 400],
  ['in the past', -60_000, 400],
])('WRK-07 AK10: with an end %s should answer %s', async (...[, ahead, status]) => {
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

  const answer = await give(jonas, { board, vote }, notes[0] ?? '');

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
  await give(mira, { board, vote: open?.id ?? '' }, notes[0] ?? '');

  await next(step.id);

  const { vote: closed } = await stateFor(emil, board);
  expect(open).toMatchObject({ question: 'Which first?', result: null });
  expect(closed).toMatchObject({ id: open?.id, result: { voters: 1 } });
});

it('WRK-07 AK4: with an account erased while the vote closes should count votes and people alike', async () => {
  const { board, notes } = await boardWithNotes(1);
  const [note = ''] = notes;
  const vote = await openVote(board);
  await give(mira, { board, vote }, note);
  const database = server.app.get<Database>(DATABASE);
  const received: unknown[] = [];
  const erase = vi.fn(async () => {
    await server.database.deleteFrom('vote_choice').where('vote_id', '=', vote).execute();
  });
  const watched = database.withPlugin({
    transformQuery: ({ node }) => node,
    transformResult: async ({ result }) => {
      const isRanking = result.rows.some((row) => 'ranking' in row || 'votes' in row);
      if (isRanking) received.push(...result.rows);
      if (isRanking && erase.mock.calls.length === 0) await erase();
      return result;
    },
  });
  const starting = vi
    .spyOn(database, 'transaction')
    .mockImplementation(() => watched.transaction());
  onTestFinished(() => {
    starting.mockRestore();
  });

  const { result } = await close(board, vote);

  expect(erase).toHaveBeenCalledOnce();
  expect(result).toEqual({ ranking: [{ object: note, votes: 1 }], voters: 1 });
  // However many people there are, only the sums leave the database.
  expect(received).toEqual([result]);
});

it('with thousands of votes should copy the results of all', async () => {
  const [from, to] = [await aylin.createBoard(), await aylin.createBoard()];
  await sql`
    insert into vote (id, board_id, question, per_person, per_object, guests_may_vote,
      started_at, closed_at, result)
    select gen_random_uuid(), ${from}::uuid, 'Earlier?', 1, 1, true, now(), now(),
      '{"ranking": [], "voters": 0}'
    from generate_series(1, 6000)
  `.execute(server.database);

  await server.database
    .transaction()
    .execute((transaction) => copyVoteResults(transaction, from, to, new Map()));

  const { count } = await server.database
    .selectFrom('vote')
    .select(sql<number>`count(*)::integer`.as('count'))
    .where('board_id', '=', to)
    .executeTakeFirstOrThrow();
  expect(count).toBe(6000);
});

it('WRK-07 AK4: with the right withdrawn while the votes are read should not tell a new result', async () => {
  const { board, notes } = await boardWithNotes(1);
  const [note = ''] = notes;
  const vote = await openVote(board);
  await give(mira, { board, vote }, note);
  const access = server.app.get(BoardAccess);
  const check = access.rightOf.bind(access);
  const withdraw = vi.fn(async () => {
    await aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('emil')}`);
    await close(board, vote);
  });
  vi.spyOn(access, 'rightOf').mockImplementationOnce(async (...given) => {
    const right = await check(...given);
    await withdraw();
    return right;
  });

  const { body } = await emil.request('GET', `/api/boards/${board}/votes`);

  const { items } = await aylin.get(`/api/boards/${board}/votes`, voteListSchema);
  expect(withdraw).toHaveBeenCalledOnce();
  expect(items[0]?.result?.voters).toBe(1);
  expect(JSON.stringify(body)).not.toContain('"voters"');
});

it.each(['votes', 'workshop'])(
  'WRK-07 AK4: with the right withdrawn while objects are looked up should tell no result in %s',
  async (list) => {
    const { board, notes } = await boardWithNotes(1);
    const [note = ''] = notes;
    const vote = await openVote(board);
    await give(mira, { board, vote }, note);
    await close(board, vote);
    const documents = server.app.get(Documents);
    const existing = documents.existing.bind(documents);
    const withdraw = vi.fn(() =>
      aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('emil')}`),
    );
    vi.spyOn(documents, 'existing').mockImplementationOnce(async (...given) => {
      await withdraw();
      return existing(...given);
    });

    const { status, body } = await emil.request('GET', `/api/boards/${board}/${list}`);

    expect(withdraw).toHaveBeenCalledOnce();
    expect(status).toBe(404);
    expect(JSON.stringify(body)).not.toContain(note);
  },
);
