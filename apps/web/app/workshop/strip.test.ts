import { expect, it } from 'vitest';
import { stripOf } from './strip';
import {
  agendaStep,
  minute,
  noon,
  openVote,
  runningRound,
  runningTimer,
  workshopState,
} from './test-support';

const presentation = {
  id: 'talk',
  presenter: { id: 'mira', name: 'Mira', color: 'berry' as const, label: null },
  frame: 'frame',
};

it('with nothing going on should stay away', () => {
  expect(stripOf(workshopState(), noon)).toBeNull();
});

it('WRK-02 AK1: with a brief, a step and a timer should show all of them', () => {
  const steps = [agendaStep('one', { type: 'open' }), agendaStep('two', { type: 'open' })];
  const state = workshopState({
    brief: 'Collect ideas',
    agenda: { current: 'two', steps },
    timer: runningTimer(5 * minute),
  });

  expect(stripOf(state, noon)).toMatchObject({
    brief: 'Collect ideas',
    step: { number: 2, count: 2 },
    time: { rest: 5 * minute },
  });
});

it.each([
  ['a running round', { round: runningRound(minute) }, 'hidden'],
  ['an open vote', { vote: openVote(minute) }, 'vote'],
  ['a presentation', { presentation, timer: runningTimer(minute) }, 'show'],
  ['only a timer', { timer: runningTimer(minute) }, 'open'],
])('WRK-02 AK1: with %s should name the phase', (_case, changes, expected) => {
  expect(stripOf(workshopState(changes), noon)?.activity).toBe(expected);
});

it('WRK-07 AK10: with a vote without a time should leave the place to the vote', () => {
  const vote = { ...openVote(minute), endsAt: null };

  expect(stripOf(workshopState({ vote }), noon)).toBeNull();
});

it('WRK-07 AK10: with a vote over days should not count its seconds', () => {
  const vote = openVote(2 * 24 * 60 * minute);

  expect(stripOf(workshopState({ vote }), noon)).toBeNull();
});

it('WRK-11 AK1: with nothing but a presentation should leave the place to it', () => {
  expect(stripOf(workshopState({ presentation }), noon)).toBeNull();
});

it('with an agenda that has not started should stay away', () => {
  const agenda = { current: null, steps: [agendaStep('one', { type: 'open' })] };

  expect(stripOf(workshopState({ agenda }), noon)).toBeNull();
});
