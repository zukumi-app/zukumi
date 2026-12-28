import { afterAll, beforeAll, expect, it } from 'vitest';
import { accountOf, startServer } from './support/server.ts';
import {
  minute,
  server,
  aylin,
  jonas,
  emil,
  openBoard,
  sendWith,
  send,
  stateFor,
  startTimer,
  restIn,
  codeOf,
  step,
  prepareAgenda,
  requests,
  setUp,
  tearDown,
} from './support/workshop.ts';

beforeAll(setUp);

afterAll(tearDown);

// Who moderates

it('with a board nobody has moderated yet should show an empty workshop', async () => {
  const board = await openBoard();

  const state = await stateFor(emil, board);

  expect(state).toMatchObject({
    version: 0,
    moderator: null,
    facilitators: { mode: 'editors', named: [] },
    isOpenForEditing: false,
    brief: null,
    timer: null,
    agenda: { current: null, steps: [] },
    turns: null,
  });
});

// Timer

it('WRK-03 AK2: with a running timer should tell everybody the same end', async () => {
  const board = await openBoard();
  await startTimer(jonas, board, 5 * minute);

  const [one, other] = await Promise.all([stateFor(jonas, board), stateFor(emil, board)]);

  expect(one.timer).toEqual(other.timer);
  expect(one.timer).toMatchObject({ durationMs: 5 * minute, remainingMs: null });
  expect(restIn(one)).toBeGreaterThan(4 * minute);
});

it('WRK-03 AK1: with a paused timer should keep the rest until it goes on', async () => {
  const board = await openBoard();
  await startTimer(jonas, board, 5 * minute);
  await send(jonas, board, 'POST /time', { change: 'pause' });
  const paused = await stateFor(jonas, board);
  server.advanceTime(minute);

  await send(jonas, board, 'POST /time', { change: 'resume' });

  const resumed = await stateFor(jonas, board);
  expect(paused.timer?.endsAt).toBeNull();
  expect(restIn(resumed)).toBeLessThanOrEqual(restIn(paused) ?? 0);
  expect(restIn(resumed)).toBeGreaterThan(4 * minute);
});

it.each([
  ['add_minute', 5 * minute, 6 * minute],
  ['add_five_minutes', 9 * minute, 10 * minute],
  ['end', -1, 0],
])('WRK-03 AK1: with "%s" should change the time for everybody', async (action, above, most) => {
  const board = await openBoard();
  await startTimer(jonas, board, 5 * minute);

  await send(jonas, board, 'POST /time', { change: action });

  const rest = restIn(await stateFor(emil, board));
  expect(rest).toBeGreaterThan(above);
  expect(rest).toBeLessThanOrEqual(most);
});

it('with no timer should say that there is nothing to pause', async () => {
  const board = await openBoard();

  const answer = await send(jonas, board, 'POST /time', { change: 'pause' });

  expect(answer.status).toBe(409);
  expect(codeOf(answer)).toBe('nothing_running');
});

it('with the timer removed should show none', async () => {
  const board = await openBoard();
  await startTimer(jonas, board);

  await send(jonas, board, 'DELETE /timer');

  expect((await stateFor(emil, board)).timer).toBeNull();
});

// Brief, turns, presentation

it('WRK-02 AK1, AK2: with a brief and tools should show both to everybody', async () => {
  const board = await openBoard();

  await send(jonas, board, 'PATCH', { brief: ' One idea per note ', tools: ['note'] });

  expect(await stateFor(emil, board)).toMatchObject({
    brief: 'One idea per note',
    tools: ['note'],
  });
});

it('WRK-10 AK3: with an order of turns should show who is next, and end it again', async () => {
  const board = await openBoard();
  const people = [accountOf('mira'), accountOf('jonas')];
  await send(jonas, board, 'PATCH', { turns: { people, position: 1 } });
  const { turns } = await stateFor(emil, board);

  await send(jonas, board, 'PATCH', { turns: null });

  expect(turns?.people.map(({ id }) => id)).toEqual(people);
  expect(turns?.position).toBe(1);
  expect((await stateFor(emil, board)).turns).toBeNull();
});

it('with one value changed should leave the others alone', async () => {
  const board = await openBoard();
  await send(jonas, board, 'PATCH', { brief: 'First', tools: ['note'] });

  await send(jonas, board, 'PATCH', { brief: 'Second' });

  expect(await stateFor(emil, board)).toMatchObject({ brief: 'Second', tools: ['note'] });
});

// Open for editing, end

it('WRK-04 AK10: with the board opened by the owner should end it after a day', async () => {
  const board = await openBoard();
  await send(aylin, board, 'PATCH', { isOpenForEditing: true });
  const now = await stateFor(emil, board);

  // Its own clock, because the sessions of the others would end as well. The clock here is some
  // minutes ahead already.
  const tomorrow = await startServer({ databaseUrl: server.databaseUrl });
  tomorrow.advanceTime(25 * 60 * minute);
  const later = await stateFor(await tomorrow.signIn('emil'), board);
  await tomorrow.close();

  expect(now.isOpenForEditing).toBe(true);
  expect(later.isOpenForEditing).toBe(false);
});

it('WRK-04 AK10: with a moderator without full access should refuse to open the board', async () => {
  const board = await openBoard();

  const { status } = await send(jonas, board, 'PATCH', { isOpenForEditing: true, brief: 'Go' });

  expect(status).toBe(403);
  expect(await stateFor(jonas, board)).toMatchObject({ version: 0, moderator: null, brief: null });
});

it('with the workshop finished should end everything but the prepared agenda', async () => {
  const board = await openBoard();
  const only = step();
  await prepareAgenda(board, [only]);
  await send(aylin, board, 'POST /agenda/next', { from: null });
  await send(aylin, board, 'PATCH', { isOpenForEditing: true });

  await send(aylin, board, 'POST /finish');

  expect(await stateFor(emil, board)).toMatchObject({
    moderator: null,
    isOpenForEditing: false,
    brief: null,
    timer: null,
    agenda: { current: null, steps: [only] },
  });
});

it.each(Object.entries(requests))(
  'ZUG-11 AK1: with the request "%s" from somebody who may only view should answer as expected',
  async (...[, [method, path, body, status]]) => {
    // Setting up every case would exceed the limit per person in one minute.
    server.advanceTime(minute);
    const board = await openBoard();

    const answer = await sendWith(emil, board, `${method} ${path}`, {
      body,
      headers: { 'if-match': '"0"' },
    });

    expect(answer.status).toBe(status);
  },
);

it.each(Object.entries(requests))(
  'ZUG-10 AK2: with the request "%s" and no access should answer as if there was no board',
  async (...[, [method, path, body]]) => {
    // Setting up every case would exceed the limit per person in one minute.
    server.advanceTime(minute);
    const board = await aylin.createBoard();

    const answer = await sendWith(emil, board, `${method} ${path}`, {
      body,
      headers: { 'if-match': '"0"' },
    });

    expect(answer.status).toBe(404);
  },
);
