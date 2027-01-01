import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import type { AgendaStep } from '@zukumi/model/service';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { queueBehindLock } from './support/locks.ts';
import { beginRound } from './support/running-round.ts';
import {
  aylin,
  codeOf,
  emil,
  minute,
  openBoard,
  prepareAgenda,
  send,
  server,
  setUp,
  startTimer,
  stateFor,
  step,
  tearDown,
} from './support/workshop.ts';

beforeAll(setUp);

afterAll(tearDown);

const vote = {
  type: 'vote',
  settings: { question: 'Which one?', perPerson: 3, perObject: 1, guestsMayVote: false },
} as const;

/** A board whose agenda is at its first step. */
async function begun(steps: readonly AgendaStep[]): Promise<{ board: Id; first: Id }> {
  const board = await openBoard();
  await prepareAgenda(board, [...steps]);
  await send(aylin, board, 'POST /agenda/next', { from: null });
  return { board, first: steps[0]?.id ?? '' };
}

it('WRK-02: with another step chosen should start it, forwards and backwards', async () => {
  const steps = [step(), step(), step({ brief: 'Look back', durationMs: 5 * minute })];
  const { board, first } = await begun(steps);
  const last = steps[2]?.id;

  const forwards = await send(aylin, board, 'POST /agenda/next', { from: first, to: last });
  const there = await stateFor(emil, board);
  const backwards = await send(aylin, board, 'POST /agenda/next', { from: last, to: first });

  expect([forwards.status, backwards.status]).toEqual([200, 200]);
  expect(there).toMatchObject({
    brief: 'Look back',
    timer: { durationMs: 5 * minute },
    agenda: { current: last },
  });
  expect((await stateFor(emil, board)).agenda.current).toBe(first);
});

it('WRK-02: with the agenda ended early should clear what it has set and begin at the first step again', async () => {
  const steps = [step(), step(), step()];
  const { board, first } = await begun(steps);

  const { status } = await send(aylin, board, 'POST /agenda/next', { from: first, to: null });

  expect(status).toBe(200);
  expect(await stateFor(emil, board)).toMatchObject({
    brief: null,
    timer: null,
    agenda: { current: null, steps },
  });
  await send(aylin, board, 'POST /agenda/next', { from: null });
  expect((await stateFor(emil, board)).agenda.current).toBe(first);
});

it('WRK-02: with a vote open should close it together with the agenda', async () => {
  const { board, first } = await begun([step({ activity: vote }), step()]);

  await send(aylin, board, 'POST /agenda/next', { from: first, to: null });

  const { agenda, vote: closed } = await stateFor(emil, board);
  expect(agenda.current).toBeNull();
  expect(closed?.result).not.toBeNull();
});

it('WRK-04: with Incognito running should end the agenda and reveal nothing', async () => {
  const { board, first } = await begun([step({ durationMs: null }), step()]);
  await beginRound(server, board);
  const before = await stateFor(emil, board);

  const { status } = await send(aylin, board, 'POST /agenda/next', { from: first, to: null });

  const { agenda, round, incognito } = await stateFor(emil, board);
  expect(status).toBe(200);
  expect(agenda.current).toBeNull();
  expect({ round, incognito }).toEqual({ round: before.round, incognito: before.incognito });
  expect(round).toMatchObject({ endsAt: null, shownAt: null });
});

it('WRK-04: with Incognito running should refuse to start another step', async () => {
  const steps = [step({ durationMs: null }), step(), step()];
  const { board, first } = await begun(steps);
  await beginRound(server, board);

  const answer = await send(aylin, board, 'POST /agenda/next', { from: first, to: steps[2]?.id });

  expect([answer.status, codeOf(answer)]).toEqual([409, 'round_running']);
  expect((await stateFor(emil, board)).agenda.current).toBe(first);
});

it.each<[string, (first: Id) => { from: Id | null; to: Id | null }]>([
  ['the running step', (first) => ({ from: first, to: first })],
  ['a step that is gone', (first) => ({ from: first, to: randomUUID() })],
  ['a step somebody else has left', () => ({ from: null, to: null })],
])('WRK-02: with %s chosen should change nothing', async (...[, choice]) => {
  const { board, first } = await begun([step(), step()]);
  const { version } = await stateFor(emil, board);

  const answer = await send(aylin, board, 'POST /agenda/next', choice(first));

  expect([answer.status, codeOf(answer)]).toEqual([409, 'step_changed']);
  expect(await stateFor(emil, board)).toMatchObject({ version, agenda: { current: first } });
});

it('WRK-02: with no agenda running should not take the timer away by ending it', async () => {
  const board = await openBoard();
  await prepareAgenda(board, [step()]);
  await startTimer(aylin, board);

  const answer = await send(aylin, board, 'POST /agenda/next', { from: null, to: null });

  expect(codeOf(answer)).toBe('step_changed');
  expect((await stateFor(emil, board)).timer).not.toBeNull();
});

it('WRK-02: with two people choosing at once should follow only the first', async () => {
  const steps = [step(), step(), step()];
  const { board, first } = await begun(steps);
  const choose = (to: Id | null) => () =>
    send(aylin, board, 'POST /agenda/next', { from: first, to });

  const answers = await queueBehindLock(server.database, board, [
    choose(steps[2]?.id ?? null),
    choose(null),
  ]);

  expect(answers.map(({ status }) => status)).toEqual([200, 409]);
  expect((await stateFor(emil, board)).agenda.current).toBe(steps[2]?.id);
});

it.each([['another step'], ['the end']])(
  'WRK-01: with %s chosen by somebody who may only look should refuse it',
  async (what) => {
    const steps = [step(), step()];
    const { board, first } = await begun(steps);
    const to = what === 'the end' ? null : steps[1]?.id;

    const { status } = await send(emil, board, 'POST /agenda/next', { from: first, to });

    expect(status).toBe(403);
    expect((await stateFor(emil, board)).agenda.current).toBe(first);
  },
);
