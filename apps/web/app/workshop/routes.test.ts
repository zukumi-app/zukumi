import { afterEach, expect, it, vi } from 'vitest';
import {
  changeTime,
  changeWorkshop,
  chooseModerator,
  finishWorkshop,
  loadWorkshop,
  removeTimer,
  requestModeration,
  saveAgenda,
  startNextStep,
  startTimer,
} from './routes';
import { saveFacilitators } from './facilitators';
import { agendaStep, answerRequests, minute, workshopState } from './test-support';

const board = '3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11';
const person = '8d3f6a44-6f0e-4a53-9f3b-0c5a7d1e2b90';
const step = agendaStep('5a1d9c7e-2b64-4f0a-8c3d-7e6f5a4b3c21', { type: 'open' });
const state = workshopState({ version: 8 });
const path = `/api/boards/${board}/workshop`;

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  ['the board opened', () => loadWorkshop(board), 'GET', '', null],
  ['a brief', () => changeWorkshop(board, { brief: 'Go' }), 'PATCH', '', { brief: 'Go' }],
  [
    'five minutes chosen',
    () => startTimer(board, 5 * minute),
    ...(['PUT', '/timer', { durationMs: 5 * minute }] as const),
  ],
  ['the timer taken away', () => removeTimer(board), 'DELETE', '/timer', null],
  ['a pause', () => changeTime(board, 'pause'), 'POST', '/time', { change: 'pause' }],
  [
    'the moderation handed on',
    () => chooseModerator(board, person),
    ...(['PUT', '/moderator', { person }] as const),
  ],
  [
    'somebody named to facilitate',
    () => saveFacilitators(board, { mode: 'named', named: [person] }),
    ...(['PUT', '/facilitators', { mode: 'named', named: [person] }] as const),
  ],
  ['the workshop finished', () => finishWorkshop(board), 'POST', '/finish', null],
] as const)(
  'WRK-01, WRK-02, WRK-03: with %s should ask for that and give the new state',
  async (...[, act, method, rest, body]) => {
    const asked = answerRequests(state);

    const answer = await act();

    expect(asked()).toMatchObject([{ method, path: path + rest, body }]);
    expect(answer).toEqual(state);
  },
);

it('WRK-02 AK3: with an agenda saved should name the version it is based on, so that nobody else loses changes', async () => {
  const asked = answerRequests(state);

  await saveAgenda(board, [step], 7);

  expect(asked()).toMatchObject([
    { method: 'PUT', path: `${path}/agenda`, body: { steps: [step] } },
  ]);
  expect(new Headers(asked()[0]?.headers).get('if-match')).toBe('"7"');
});

it.each([
  ['a view', { x: 1, y: 2 }, { from: step.id, center: { x: 1, y: 2 } }],
  ['no picture of the board yet', null, { from: step.id }],
])(
  'WRK-02 AK3, WRK-04 AK12: with %s should name the step the person sees, so that two clicks skip none',
  async (_case, center, body) => {
    const asked = answerRequests(state);

    await startNextStep(board, { from: step.id }, center);

    expect(asked()).toEqual([
      expect.objectContaining({ method: 'POST', path: `${path}/agenda/next`, body }),
    ]);
  },
);

it.each([
  ['another step', person],
  ['the end', null],
])('WRK-02: with %s chosen should name it beside the step the person sees', async (_case, to) => {
  const asked = answerRequests(state);

  await startNextStep(board, { from: step.id, to }, null);

  expect(asked()).toMatchObject([{ path: `${path}/agenda/next`, body: { from: step.id, to } }]);
});

it('WRK-01 AK3: with the moderation wanted should ask whoever moderates', async () => {
  const asked = answerRequests(null);

  await requestModeration(board);

  expect(asked()).toMatchObject([{ method: 'POST', path: `${path}/moderator/request` }]);
});
