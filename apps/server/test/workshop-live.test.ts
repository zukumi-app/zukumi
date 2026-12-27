import { randomUUID } from 'node:crypto';
import {
  voteInfoSchema,
  workshopStateSchema,
  type BoardView,
  type Id,
  type WorkshopState,
} from '@zukumi/model';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { Client } from './support/client.ts';
import { createLink, joinedGuest } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type Person, type TestServer } from './support/server.ts';

const minute = 60_000;
const patience = { timeout: 10_000, interval: 20 };
const view: BoardView = { center: { x: 40, y: -20 }, zoom: 0.5 };
let first: TestServer;
let second: TestServer;
/** Owns the boards. On the first instance, like Mira. */
let aylin: Client;
let mira: Client;
/** Moderates. On the second instance. */
let jonas: Client;
let opened: LiveConnection[] = [];

beforeAll(async () => {
  first = await startServer();
  second = await startServer({ databaseUrl: first.databaseUrl });
  [aylin, mira, jonas] = await Promise.all([
    first.signIn('aylin'),
    first.signIn('mira'),
    second.signIn('jonas'),
  ]);
});

afterEach(async () => {
  await Promise.all(opened.map(leave));
  opened = [];
});

afterAll(async () => {
  await Promise.all([first.close(), second.close()]);
});

async function openBoard(): Promise<Id> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await aylin.share(board, accountOf('mira'), 'edit');
  return board;
}

async function join(client: Client, board: Id): Promise<LiveConnection> {
  const connection = await LiveConnection.join(client, board);
  opened.push(connection);
  return connection;
}

async function leave({ socket, closed }: LiveConnection): Promise<void> {
  socket.terminate();
  await closed;
}

function send(client: Client, board: Id, method: string, path: string, body?: unknown) {
  return client.request(method, `/api/boards/${board}/workshop${path}`, {
    ...(body !== undefined && { body }),
  });
}

async function startVote(
  board: Id,
  durationMs: number | null = null,
  guestsMayVote = true,
): Promise<Id> {
  const { body } = await aylin.request('POST', `/api/boards/${board}/votes`, {
    body: {
      question: 'Which first?',
      perPerson: 3,
      perObject: 1,
      guestsMayVote,
      frame: null,
      durationMs,
      endsAt: null,
    },
  });
  return voteInfoSchema.parse(body).id;
}

/** Both clocks go on together, as with real instances. */
function advanceTime(milliseconds: number): void {
  for (const server of [first, second]) server.advanceTime(milliseconds);
}

async function stateWith(
  connection: LiveConnection,
  fits: (state: WorkshopState) => boolean,
): Promise<WorkshopState> {
  const { state } = await connection.next('workshop', (message) => fits(message.state));
  return state;
}

function moderatedBy(person: Person, isAway = false) {
  return ({ moderator }: WorkshopState) =>
    moderator?.person.id === accountOf(person) && moderator.isAway === isAway;
}

async function lastSignOfLife(board: Id): Promise<number> {
  const { seen } = await first.database
    .selectFrom('workshop')
    .select('moderator_seen_at as seen')
    .where('board_id', '=', board)
    .executeTakeFirstOrThrow();
  return seen?.getTime() ?? 0;
}

it('with somebody arriving should tell them the state of the workshop', async () => {
  const board = await openBoard();
  await send(aylin, board, 'PATCH', '', { brief: 'Collect ideas' });

  const connection = await join(jonas, board);

  const { brief } = await stateWith(connection, () => true);
  expect(brief).toBe('Collect ideas');
});

it('WRK-03 AK2: with a timer started should show the same end on both instances', async () => {
  const board = await openBoard();
  const [here, there] = [await join(aylin, board), await join(jonas, board)];

  await send(aylin, board, 'PUT', '/timer', { durationMs: 5 * minute });

  const [near, far] = await Promise.all(
    [here, there].map((connection) => stateWith(connection, ({ timer }) => timer !== null)),
  );
  expect(near?.timer).toEqual(far?.timer);
  expect(near?.version).toBe(far?.version);
});

it('with somebody arriving late should tell them the time of now', async () => {
  const board = await openBoard();
  const early = await join(aylin, board);
  const before = await stateWith(early, () => true);
  advanceTime(minute);

  const late = await join(mira, board);

  const after = await stateWith(late, () => true);
  expect(Date.parse(after.serverTime) - Date.parse(before.serverTime)).toBeGreaterThanOrEqual(
    minute,
  );
});

it('WRK-01 AK4: with the moderator only listening should not take them for away', async () => {
  const board = await openBoard();
  const observer = await join(mira, board);
  await join(jonas, board);
  await send(jonas, board, 'PUT', '/timer', { durationMs: 30 * minute });
  await stateWith(observer, moderatedBy('jonas'));

  for (const _ of [1, 2, 3]) {
    const before = await lastSignOfLife(board);
    advanceTime(minute);
    // One from right before the clock was moved does not count.
    await vi.waitUntil(async () => (await lastSignOfLife(board)) >= before + minute, patience);
  }

  const { moderator } = await mira.get(`/api/boards/${board}/workshop`, workshopStateSchema);
  expect(moderator).toMatchObject({ person: { id: accountOf('jonas') }, isAway: false });
  expect(observer.of('workshop').some(({ state }) => state.moderator?.isAway)).toBe(false);
});

it('WRK-01 AK3: with the moderator gone for two minutes should tell everybody', async () => {
  const board = await openBoard();
  const observer = await join(mira, board);
  const moderator = await join(jonas, board);
  await send(jonas, board, 'PUT', '/timer', { durationMs: 30 * minute });
  await stateWith(observer, moderatedBy('jonas'));
  await leave(moderator);

  advanceTime(2 * minute + 1);

  const { timer } = await stateWith(observer, moderatedBy('jonas', true));
  expect(timer?.endsAt).not.toBeNull();
});

it('WRK-01 AK3: with the moderator still there but without the right should tell everybody', async () => {
  const board = await openBoard();
  await send(jonas, board, 'PUT', '/timer', { durationMs: 5 * minute });
  const [observer, moderator] = [await join(mira, board), await join(jonas, board)];
  await stateWith(observer, moderatedBy('jonas'));

  await aylin.share(board, accountOf('jonas'), 'view');

  await stateWith(observer, moderatedBy('jonas', true));
  // Further signs of life must not bring the moderation back.
  advanceTime(minute);
  await moderator.next('access');
  await send(mira, board, 'PUT', '/timer', { durationMs: minute });
  const { moderator: next } = await stateWith(observer, moderatedBy('mira'));
  expect(next?.isAway).toBe(false);
});

it('WRK-01 AK3: with the moderator back should tell everybody', async () => {
  const board = await openBoard();
  const observer = await join(mira, board);
  await send(jonas, board, 'PUT', '/timer', { durationMs: 30 * minute });
  await stateWith(observer, moderatedBy('jonas'));
  advanceTime(2 * minute + 1);
  const { version } = await stateWith(observer, moderatedBy('jonas', true));

  await join(jonas, board);

  await stateWith(observer, (state) => state.version > version && moderatedBy('jonas')(state));
});

it('ZUS-03 AK2: with everybody summoned should tell both instances at once', async () => {
  const board = await openBoard();
  const [observer, moderator] = [await join(mira, board), await join(jonas, board)];
  await send(jonas, board, 'PUT', '/timer', { durationMs: minute });
  await stateWith(moderator, moderatedBy('jonas'));

  moderator.send({ type: 'summon', view });

  const [far, near] = await Promise.all([observer.next('summoned'), moderator.next('summoned')]);
  expect(far).toEqual(near);
  expect(far).toMatchObject({ by: { id: accountOf('jonas') }, view });
});

it('WRK-01 AK4: with somebody else moderating should summon nobody', async () => {
  const board = await openBoard();
  const [observer, moderator] = [await join(mira, board), await join(jonas, board)];
  await send(jonas, board, 'PUT', '/timer', { durationMs: minute });
  observer.send({ type: 'summon', view: { ...view, zoom: 2 } });
  // The answer to a change proves that the server has handled the message before.
  observer.send({ type: 'transactions', transactions: [{ id: randomUUID(), operations: [] }] });
  await observer.next('results');

  moderator.send({ type: 'summon', view });

  await observer.next('summoned');
  expect(observer.of('summoned').map((message) => message.view)).toEqual([view]);
});

it('WRK-01 AK4: with the moderation requested should ask the moderator only', async () => {
  const board = await openBoard();
  const [owner, moderator] = [await join(aylin, board), await join(jonas, board)];
  await send(jonas, board, 'PUT', '/timer', { durationMs: minute });
  await Promise.all([owner, moderator].map((each) => stateWith(each, moderatedBy('jonas'))));

  const { status } = await send(mira, board, 'POST', '/moderator/request');

  const { by } = await moderator.next('moderation_requested');
  expect(status).toBe(204);
  expect(by.id).toBe(accountOf('mira'));
  expect(owner.of('moderation_requested')).toEqual([]);
});

it('WRK-01 AK1: with somebody who may not moderate should refuse the request', async () => {
  const board = await openBoard();
  await aylin.share(board, accountOf('mira'), 'comment');

  const { status } = await send(mira, board, 'POST', '/moderator/request');

  expect(status).toBe(403);
});

it('ZUS-03 AK1: with the view of a person moved should show it to the other instance', async () => {
  const board = await openBoard();
  const [here, there] = [await join(aylin, board), await join(jonas, board)];
  const { connection } = await here.next('welcome');

  here.send({
    type: 'presence',
    presence: { pointer: null, selection: [], writing: null, moving: null, view },
  });

  const { changed } = await there.next('presence', (message) =>
    message.changed.some((person) => person.connection === connection),
  );
  expect(changed[0]?.presence.view).toEqual(view);
});

it('WRK-07 AK3: with somebody done should tell everybody the number and never who', async () => {
  const board = await openBoard();
  const [observer, voter] = [await join(aylin, board), await join(jonas, board)];
  const vote = await startVote(board);
  await observer.next('vote_progress', ({ done, total }) => done === 0 && total === 2);
  await jonas.request('PUT', `/api/boards/${board}/votes/${vote}/done`);

  // The number is passed on every few seconds only.
  advanceTime(5_000);

  const progress = await observer.next('vote_progress', ({ done }) => done === 1);
  await voter.next('changed', ({ area }) => area === 'own_votes');
  expect(progress).toEqual({ type: 'vote_progress', vote, done: 1, total: 2 });
  expect(observer.of('changed')).toEqual([]);
});

it('WRK-07 AK3: with a vote just ended should tell newcomers nothing about its progress', async () => {
  const board = await openBoard();
  const observer = await join(aylin, board);
  const vote = await startVote(board);
  await observer.next('vote_progress');
  await aylin.request('POST', `/api/boards/${board}/votes/${vote}/close`);
  await stateWith(observer, (state) => !!state.vote?.result);

  const newcomer = await join(aylin, board);

  await newcomer.next('workshop');
  newcomer.socket.close();
  // Everything sent before has arrived by then.
  await newcomer.closed;
  expect(newcomer.of('vote_progress')).toEqual([]);
});

it('WRK-07 AK9: with a vote for people with an account only should not count guests', async () => {
  const board = await openBoard();
  const { token } = await createLink(aylin, board);
  const observer = await join(aylin, board);
  await join(await joinedGuest(first.url, token), board);

  await startVote(board, null, false);

  const { total } = await observer.next('vote_progress');
  expect(total).toBe(1);
});

it('WRK-07 AK10: with the time of a vote up should show the result to everybody', async () => {
  const board = await openBoard();
  const [here, there] = [await join(aylin, board), await join(jonas, board)];
  await startVote(board, minute);

  advanceTime(minute + 1);

  const states = await Promise.all(
    [here, there].map((connection) => stateWith(connection, ({ vote }) => !!vote?.result)),
  );
  expect(states.map(({ vote }) => vote?.result)).toEqual([
    { ranking: [], voters: 0 },
    { ranking: [], voters: 0 },
  ]);
});
