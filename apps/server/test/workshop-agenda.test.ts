import { randomUUID } from 'node:crypto';
import type { WorkshopState } from '@zukumi/model/service';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Client } from './support/client.ts';
import { queueBehindLock } from './support/locks.ts';
import { beginRound } from './support/running-round.ts';
import { accountOf } from './support/server.ts';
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
  codeOf,
  step,
  prepareAgenda,
  addFrames,
  hidden,
  setUp,
  tearDown,
} from './support/workshop.ts';

beforeAll(setUp);

afterAll(tearDown);

// Agenda

it('WRK-02 AK3: with the next step should set brief, tools and time together', async () => {
  const board = await openBoard();
  const steps = [step(), step({ brief: 'Look', tools: ['hand'], activity: { type: 'show' } })];
  await prepareAgenda(board, steps);
  await send(aylin, board, 'POST /agenda/next', { from: null });

  await send(aylin, board, 'POST /agenda/next', { from: steps[0]?.id });

  const state = await stateFor(emil, board);
  expect(state).toMatchObject({
    brief: 'Look',
    tools: ['hand'],
    timer: { durationMs: 3 * minute },
    agenda: { current: steps[1]?.id, steps },
  });
});

it('WRK-02 AK3: with the last step done should end the agenda', async () => {
  const board = await openBoard();
  const only = step();
  await prepareAgenda(board, [only]);
  await send(aylin, board, 'POST /agenda/next', { from: null });

  await send(aylin, board, 'POST /agenda/next', { from: only.id });

  expect(await stateFor(emil, board)).toMatchObject({
    brief: null,
    timer: null,
    agenda: { current: null, steps: [only] },
  });
});

it('WRK-11 AK1: with a step that presents should show its frame to everybody', async () => {
  const board = await openBoard();
  const { second } = await addFrames(board);
  await prepareAgenda(board, [step({ activity: { type: 'show' }, frame: second })]);

  await send(jonas, board, 'POST /agenda/next', { from: null });

  const { presentation, timer } = await stateFor(emil, board);
  expect(presentation).toMatchObject({ frame: second, presenter: { id: accountOf('jonas') } });
  expect(timer).toMatchObject({ durationMs: 3 * minute });
});

it.each([
  ['no frame', null],
  ['a frame that is gone', randomUUID()],
])(
  'WRK-11 AK1: with %s for a step that presents should begin with the first one',
  async (...[, frame]) => {
    const board = await openBoard();
    const { first } = await addFrames(board);
    await prepareAgenda(board, [step({ activity: { type: 'show' }, frame })]);

    await send(jonas, board, 'POST /agenda/next', { from: null });

    expect((await stateFor(emil, board)).presentation).toMatchObject({ frame: first });
  },
);

it('WRK-11 AK1: with no frame on the board should go on without a presentation', async () => {
  const board = await openBoard();
  const only = step({ activity: { type: 'show' } });
  await prepareAgenda(board, [only]);

  const { status } = await send(jonas, board, 'POST /agenda/next', { from: null });

  const { agenda, presentation } = await stateFor(emil, board);
  expect(status).toBe(200);
  expect({ current: agenda.current, presentation }).toEqual({
    current: only.id,
    presentation: null,
  });
});

it.each([
  ['another step', [step()]],
  ['the end of the agenda', []],
])('WRK-11 AK1: with %s behind it should end the presentation', async (...[, others]) => {
  const board = await openBoard();
  await addFrames(board);
  const presenting = step({ activity: { type: 'show' } });
  await prepareAgenda(board, [presenting, ...others]);
  await send(jonas, board, 'POST /agenda/next', { from: null });
  const during = await stateFor(emil, board);

  await send(jonas, board, 'POST /agenda/next', { from: presenting.id });

  expect(during.presentation).not.toBeNull();
  expect((await stateFor(emil, board)).presentation).toBeNull();
});

it('WRK-02 AK3: with two people going on at once should skip no step', async () => {
  const board = await openBoard();
  const steps = [step(), step(), step()];
  await prepareAgenda(board, steps);
  const next = (client: Client) => send(client, board, 'POST /agenda/next', { from: null });

  const answers = await queueBehindLock(server.database, board, [
    () => next(aylin),
    () => next(aylin),
  ]);

  const { agenda } = await stateFor(emil, board);
  expect(answers.map(({ status }) => status)).toEqual([200, 409]);
  expect(agenda.current).toBe(steps[0]?.id);
});

it('WRK-02 AK3: with a hidden step should begin its round with the time of the step', async () => {
  const board = await openBoard();
  const only = step({ activity: hidden });
  await prepareAgenda(board, [only]);

  const { status } = await send(aylin, board, 'POST /agenda/next', {
    from: null,
    center: { x: 0, y: 0 },
  });

  const state = await stateFor(emil, board);
  expect(status).toBe(200);
  expect(state).toMatchObject({
    brief: only.brief,
    timer: null,
    agenda: { current: only.id },
    round: { ...hidden.settings, durationMs: only.durationMs, shownAt: null },
  });
});

it('WRK-02 AK3: with a hidden step in a frame that is gone should stay where it is', async () => {
  const board = await openBoard();
  const area = { type: 'frame', frame: randomUUID() } as const;
  const activity = { type: 'hidden', settings: { ...hidden.settings, area } } as const;
  await prepareAgenda(board, [step({ activity })]);

  const { status } = await send(aylin, board, 'POST /agenda/next', { from: null });

  const { agenda, round } = await stateFor(emil, board);
  expect(status).toBe(400);
  expect({ current: agenda.current, round }).toEqual({ current: null, round: null });
});

it('with a round running should not go on to the next step', async () => {
  const board = await openBoard();
  const [first, second] = [step({ durationMs: null }), step()];
  await prepareAgenda(board, [first, second]);
  await send(aylin, board, 'POST /agenda/next', { from: null });
  await beginRound(server, board);

  const answer = await send(aylin, board, 'POST /agenda/next', { from: first.id });

  const { agenda, round } = await stateFor(emil, board);
  expect([answer.status, codeOf(answer)]).toEqual([409, 'round_running']);
  expect(agenda.current).toBe(first.id);
  expect(round).toMatchObject({ endsAt: null, shownAt: null });
});

it('with a round running should not finish the workshop', async () => {
  const board = await openBoard();
  await startTimer(aylin, board);
  await beginRound(server, board);

  const answer = await send(aylin, board, 'POST /finish');

  const { moderator, timer } = await stateFor(emil, board);
  expect([answer.status, codeOf(answer)]).toEqual([409, 'round_running']);
  expect(moderator?.person.id).toBe(accountOf('aylin'));
  expect(timer).not.toBeNull();
});

it('WRK-03 AK1: with a round and a timer should add a minute to the round', async () => {
  const board = await openBoard();
  await startTimer(aylin, board);
  await beginRound(server, board, 3 * minute);
  const before = await stateFor(emil, board);

  await send(aylin, board, 'POST /time', { change: 'add_minute' });

  const { round, timer } = await stateFor(emil, board);
  const endOf = (each: WorkshopState['round']) => Date.parse(each?.endsAt ?? '');
  expect(endOf(round) - endOf(before.round)).toBe(minute);
  expect(timer?.endsAt).toBe(before.timer?.endsAt);
});

it('WRK-03 AK1: with a round without limit should add the minute to the timer and end the round', async () => {
  const board = await openBoard();
  await startTimer(aylin, board);
  await beginRound(server, board);
  const before = await stateFor(emil, board);

  await send(aylin, board, 'POST /time', { change: 'add_minute' });

  const { round, timer } = await stateFor(emil, board);
  const endOf = (each: WorkshopState['timer']) => Date.parse(each?.endsAt ?? '');
  expect(endOf(timer) - endOf(before.timer)).toBe(minute);
  expect(round?.endsAt).toBeNull();

  await send(aylin, board, 'POST /time', { change: 'end' });

  const after = await stateFor(emil, board);
  expect(after.round?.endsAt).not.toBeNull();
  expect(after.timer?.endsAt).toBe(timer?.endsAt);
});

it('with nothing prepared should refuse the next step', async () => {
  const board = await openBoard();

  const answer = await send(jonas, board, 'POST /agenda/next', { from: null });

  expect(answer.status).toBe(409);
  expect(codeOf(answer)).toBe('step_changed');
});

it('with an agenda changed by somebody else should refuse to replace it', async () => {
  const board = await openBoard();
  await prepareAgenda(board, [step()]);

  const answer = await sendWith(jonas, board, 'PUT /agenda', {
    body: { steps: [] },
    headers: { 'if-match': '"0"' },
  });

  expect(answer.status).toBe(412);
  expect((await stateFor(emil, board)).agenda.steps).toHaveLength(1);
});

it('with the current step removed should be at no step', async () => {
  const board = await openBoard();
  await prepareAgenda(board, [step()]);
  await send(aylin, board, 'POST /agenda/next', { from: null });

  await prepareAgenda(board, [step()]);

  expect((await stateFor(emil, board)).agenda.current).toBeNull();
});

it('with the same step on two boards should keep them apart', async () => {
  const [one, other] = await Promise.all([openBoard(), openBoard()]);
  const shared = step();
  await prepareAgenda(one, [shared]);

  const { status } = await prepareAgenda(other, [{ ...shared, brief: 'Elsewhere' }]);

  expect(status).toBe(200);
  expect((await stateFor(emil, one)).agenda.steps).toEqual([shared]);
});
