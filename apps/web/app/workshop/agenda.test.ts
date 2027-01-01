import { agendaSchema } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import {
  concernsOfEnding,
  endingOf,
  endsForeignSlides,
  placeOf,
  isComplete,
  moved,
  newStep,
  nextStepOf,
  withActivity,
  withNames,
  withPlace,
  withStep,
} from './agenda';
import {
  minute,
  noon,
  openVote,
  pausedTimer,
  runningRound,
  runningTimer,
  workshopState,
} from './test-support';

const [first, second, third] = [newStep('1'), newStep('2'), newStep('3')];
const steps = [first, second, third];

it('WRK-02 AK3: with a step moved down should change places with the next one', () => {
  expect(moved(steps, '1', 1).map(({ id }) => id)).toEqual(['2', '1', '3']);
});

it.each([
  ['the first step moved up', '1', -1],
  ['the last step moved down', '3', 1],
  ['a step that is gone', '4', 1],
] as const)('WRK-02 AK3: with %s should keep the order', (_case, id, direction) => {
  expect(moved(steps, id, direction)).toBe(steps);
});

it.each([
  ['nothing started', null, { type: 'step', step: first, number: 1 }],
  ['the first step running', '1', { type: 'step', step: second, number: 2 }],
  ['the last step running', '3', { type: 'end' }],
])('WRK-02 AK3: with %s should know what comes next', (_case, current, expected) => {
  expect(nextStepOf({ current, steps })).toEqual(expected);
});

it('with no agenda should have nothing next', () => {
  expect(nextStepOf({ current: null, steps: [] })).toBeNull();
});

it.each([
  ['nothing else running', {}, []],
  ['a timer', { timer: runningTimer(minute) }, ['timer']],
  ['a paused timer', { timer: pausedTimer(minute) }, ['timer']],
  ['the time of the timer over', { timer: runningTimer(0, minute) }, []],
  ['an open vote', { vote: openVote(minute) }, ['vote']],
  [
    'a vote that has ended',
    { vote: { ...openVote(minute), result: { ranking: [], voters: 0 } } },
    [],
  ],
  ['Incognito', { round: runningRound(minute) }, ['hidden']],
  [
    'Incognito over',
    { round: { ...runningRound(0), shownAt: new Date(noon - minute).toISOString() } },
    [],
  ],
  [
    'everything at once',
    { timer: runningTimer(minute), vote: openVote(minute), round: runningRound(minute) },
    ['timer', 'vote', 'hidden'],
  ],
])(
  'WRK-02: with %s should name what the end of the agenda concerns',
  (_case, changes, expected) => {
    expect(concernsOfEnding(workshopState(changes), noon)).toEqual(expected);
  },
);

it('WRK-07 AK1: with a step turned into a vote should ask what the brief says', () => {
  const step = withActivity({ ...first, brief: 'What comes first?' }, 'vote');

  expect(step.activity).toEqual({
    type: 'vote',
    settings: { question: 'What comes first?', perPerson: 3, perObject: 1, guestsMayVote: false },
  });
});

it('with the kind of a step chosen again should keep its settings', () => {
  const step = withActivity({ ...first, brief: 'Before' }, 'vote');

  expect(withActivity({ ...step, brief: 'After' }, 'vote').activity).toBe(step.activity);
});

it.each(['open', 'hidden', 'vote', 'show'] as const)(
  'WRK-02 AK3: with "%s" chosen should make a step that the server accepts',
  (type) => {
    const id = '00000000-0000-4000-8000-000000000001';
    const other = withActivity(newStep(id), type === 'show' ? 'open' : 'show');

    const step = withActivity({ ...other, brief: 'Ideas' }, type);

    const { steps: accepted } = agendaSchema.parse({ steps: [step] });
    expect(accepted[0]?.activity.type).toBe(type);
  },
);

it('WRK-02 AK3: with a step in a frame turned into a hidden one should hide what is written there', () => {
  const step = withActivity({ ...first, frame: 'frame', tools: ['text'] }, 'hidden');

  expect(step).toMatchObject({
    tools: null,
    activity: { settings: { area: { type: 'frame', frame: 'frame' }, names: 'shown' } },
  });
});

it.each([
  ['another frame', 'other', { type: 'frame', frame: 'other' }],
  ['the whole board', null, { type: 'board' }],
])(
  'WRK-02 AK3: with a hidden step moved to %s should hide what is written there',
  (_case, frame, area) => {
    const step = withPlace(withActivity({ ...first, frame: 'frame' }, 'hidden'), frame);

    expect(step).toMatchObject({ frame, activity: { settings: { area } } });
  },
);

it('WRK-02 AK3, WRK-05 AK1: with a hidden step without names should show others only the number', () => {
  const step = withNames(withActivity({ ...first, frame: 'frame' }, 'hidden'), 'anonymous');

  expect(step.activity).toMatchObject({
    settings: {
      area: { type: 'frame', frame: 'frame' },
      names: 'anonymous',
      others: 'count',
      look: { color: 'straw' },
    },
  });
});

it('with a vote without a question should not be complete', () => {
  expect(isComplete(withActivity(first, 'vote'))).toBe(false);
});

it('WRK-02 AK3: with an open step moved to a frame should change nothing but the place', () => {
  expect(withPlace(first, 'frame')).toEqual({ ...first, frame: 'frame' });
});

it('WRK-02 AK3: with names chosen for a step that hides nothing should leave the step alone', () => {
  expect(withNames(first, 'anonymous')).toBe(first);
});

it('WRK-02 AK3: with one step changed should keep the others and the order', () => {
  const changed = { ...second, brief: 'Sort' };

  expect(withStep(steps, changed)).toEqual([first, changed, third]);
});

it.each(['1', '3'])('WRK-02: with step %s running should name the end', (from) => {
  expect(endingOf(from)).toEqual({ from, to: null });
});

const presentation = {
  id: 'talk',
  presenter: { id: 'mira', name: 'Mira', color: 'berry', label: null },
  frame: 'frame',
} as const;

it.each([
  ['somebody else presenting', 'aylin', first, presentation, true],
  ['the own slides', 'mira', first, presentation, false],
  ['the slides of the step', 'aylin', withActivity(first, 'show'), presentation, false],
  ['nobody presenting', 'aylin', first, null, false],
])('WRK-02: with %s should know whether the end concerns them', (...row) => {
  const [, own, step, shown, expected] = row;
  const state = workshopState({
    agenda: { current: step.id, steps: [step] },
    presentation: shown,
  });

  expect(endsForeignSlides(state, own)).toBe(expected);
});

it.each([
  ['its own frame', 'show', 'b', 'b'],
  ['the first frame in place of one that is gone', 'show', 'gone', 'a'],
  ['the first frame without any chosen', 'show', null, 'a'],
  ['the whole board', 'open', null, null],
] as const)('WRK-02: with a step should offer %s', (_case, activity, frame, expected) => {
  const step = { ...withActivity(first, activity), frame };

  expect(placeOf(step, [{ id: 'a' }, { id: 'b' }])).toBe(expected);
});
