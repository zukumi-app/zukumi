import type { Id } from '@zukumi/model';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { accountOf } from './support/server.ts';
import {
  minute,
  server,
  aylin,
  jonas,
  mira,
  lotte,
  emil,
  openBoard,
  send,
  stateFor,
  startTimer,
  restIn,
  codeOf,
  step,
  prepareAgenda,
  setUp,
  tearDown,
} from './support/workshop.ts';

beforeAll(setUp);

afterAll(tearDown);

it('WRK-01 AK4: with a started timer should make the person the moderator', async () => {
  const board = await openBoard();

  await startTimer(jonas, board);

  const { moderator } = await stateFor(emil, board);
  expect(moderator).toMatchObject({ person: { id: accountOf('jonas') }, isAway: false });
});

it.each([
  ['somebody else who may edit', () => mira, 403],
  ['the moderator', () => jonas, 200],
  ['the owner of the board', () => aylin, 200],
])(
  'WRK-01 AK4: with a moderator on the board should answer %s with %s',
  async (...[, who, status]) => {
    const board = await openBoard();
    await startTimer(jonas, board);

    const answer = await send(who(), board, 'POST /time', { change: 'pause' });

    expect(answer.status).toBe(status);
  },
);

it('WRK-01 AK4: with the agenda begun should make the person the moderator', async () => {
  const board = await openBoard();
  await prepareAgenda(board, [step()]);

  await send(jonas, board, 'POST /agenda/next', { from: null });

  const { moderator } = await stateFor(emil, board);
  expect(moderator).toMatchObject({ person: { id: accountOf('jonas') }, isAway: false });
});

it.each([
  ['go on to the next step', '/agenda/next'],
  ['finish the workshop', '/finish'],
])('WRK-01 AK4: with a moderator on the board should let nobody else %s', async (...[, path]) => {
  const board = await openBoard();
  const [first, second] = [step(), step()];
  await prepareAgenda(board, [first, second]);
  await send(jonas, board, 'POST /agenda/next', { from: null });

  const answer = await send(
    mira,
    board,
    `POST ${path}`,
    path === '/finish' ? undefined : { from: first.id },
  );

  const { agenda, moderator } = await stateFor(emil, board);
  expect([answer.status, codeOf(answer)]).toEqual([403, 'forbidden']);
  expect(agenda.current).toBe(first.id);
  expect(moderator?.person.id).toBe(accountOf('jonas'));
});

it('WRK-01 AK4: with the owner stepping in should leave the moderator in charge', async () => {
  const board = await openBoard();
  await startTimer(jonas, board);

  await send(aylin, board, 'POST /time', { change: 'pause' });

  const { moderator } = await stateFor(aylin, board);
  expect(moderator?.person.id).toBe(accountOf('jonas'));
});

it.each<[string, (board: Id) => Promise<unknown>]>([
  ['a lower right', (board) => aylin.share(board, accountOf('jonas'), 'comment')],
  [
    'no access',
    (board) => aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('jonas')}`),
  ],
  [
    'somebody else named instead',
    (board) =>
      send(aylin, board, 'PUT /facilitators', { mode: 'named', named: [accountOf('mira')] }),
  ],
])(
  'WRK-01 AK3: with %s for the moderator should let others take over at once',
  async (...[, withdraw]) => {
    const board = await openBoard();
    await startTimer(jonas, board);

    await withdraw(board);

    const before = await stateFor(mira, board);
    const { status } = await send(mira, board, 'POST /time', { change: 'pause' });
    expect(before.moderator).toMatchObject({ person: { id: accountOf('jonas') }, isAway: true });
    expect(status).toBe(200);
    expect((await stateFor(mira, board)).moderator).toMatchObject({
      person: { id: accountOf('mira') },
      isAway: false,
    });
  },
);

it('WRK-01 AK1: with a guest who is not named should refuse to let them moderate', async () => {
  const board = await openBoard();

  const { status } = await startTimer(lotte, board);

  expect(status).toBe(403);
});

it('WRK-01 AK1: with a named guest should let them moderate', async () => {
  const board = await openBoard();
  await send(aylin, board, 'PUT /facilitators', {
    mode: 'editors',
    named: [accountOf('lotte')],
  });

  const { status } = await startTimer(lotte, board);

  expect(status).toBe(200);
});

it('WRK-01 AK1: with moderation for named people only should refuse other editors', async () => {
  const board = await openBoard();
  await send(aylin, board, 'PUT /facilitators', { mode: 'named', named: [accountOf('mira')] });

  const [refused, allowed] = [await startTimer(jonas, board), await startTimer(mira, board)];

  expect([refused.status, allowed.status]).toEqual([403, 200]);
});

it('with an editor should not let them choose who moderates', async () => {
  const board = await openBoard();

  const { status } = await send(jonas, board, 'PUT /facilitators', { mode: 'named', named: [] });

  expect(status).toBe(403);
});

it.each([
  ['a facilitator', '/facilitators', (id: Id) => ({ mode: 'editors', named: [id] }), 'PUT'],
  ['the next moderator', '/moderator', (id: Id) => ({ person: id }), 'PUT'],
  ['part of the turns', '', (id: Id) => ({ turns: { people: [id], position: 0 } }), 'PATCH'],
])('with somebody from outside as %s should refuse it', async (...[, path, bodyFor, method]) => {
  const board = await aylin.createBoard();

  const { status } = await send(aylin, board, `${method} ${path}`, bodyFor(accountOf('emil')));

  expect(status).toBe(400);
});

it('WRK-01 AK3: with the moderation handed over should give up control', async () => {
  const board = await openBoard();
  await startTimer(jonas, board);
  await send(jonas, board, 'PUT /moderator', { person: accountOf('mira') });

  const [before, now] = [
    await send(jonas, board, 'POST /time', { change: 'pause' }),
    await send(mira, board, 'POST /time', { change: 'pause' }),
  ];

  expect([before.status, now.status]).toEqual([403, 200]);
});

it('with somebody who may only view should not make them the moderator', async () => {
  const board = await openBoard();

  const { status } = await send(jonas, board, 'PUT /moderator', { person: accountOf('emil') });

  expect(status).toBe(400);
});

it('WRK-01 AK3: with the moderator away for two minutes should let somebody else take over', async () => {
  const board = await openBoard();
  await startTimer(jonas, board, 10 * minute);
  server.advanceTime(2 * minute + 1);

  const { status } = await send(mira, board, 'PUT /moderator', { person: accountOf('mira') });

  const state = await stateFor(emil, board);
  expect(status).toBe(200);
  expect(state.moderator).toMatchObject({ person: { id: accountOf('mira') }, isAway: false });
  expect(restIn(state)).toBeLessThan(8 * minute);
  expect(restIn(state)).toBeGreaterThan(7 * minute);
});

it('WRK-01 AK3: with the moderator away should tell everybody', async () => {
  const board = await openBoard();
  await startTimer(jonas, board);
  server.advanceTime(2 * minute + 1);

  const { moderator } = await stateFor(emil, board);

  expect(moderator?.isAway).toBe(true);
});
