import { expect, it } from 'vitest';
import { currentTime, momentBetween, untilNextSecond, type CurrentTime } from './current-time';
import {
  minute,
  noon,
  openVote,
  pausedTimer,
  runningRound,
  runningTimer,
  workshopState,
} from './test-support';

function look(changes: Partial<CurrentTime> = {}): CurrentTime {
  return { of: 'timer', endsAt: 'end', rest: 5 * minute, isPaused: false, ...changes };
}

it('WRK-03 AK2: with a running timer should count towards its end', () => {
  const state = workshopState({ timer: runningTimer(5 * minute) });

  expect(currentTime(state, noon + minute)).toMatchObject({ of: 'timer', rest: 4 * minute });
});

it('WRK-03 AK1: with a paused timer should keep its rest', () => {
  const state = workshopState({ timer: pausedTimer(2 * minute) });

  expect(currentTime(state, noon + minute)).toMatchObject({ rest: 2 * minute, isPaused: true });
});

it('with a round, a vote and a timer should look at the round', () => {
  const state = workshopState({
    round: runningRound(minute),
    vote: openVote(2 * minute),
    timer: runningTimer(3 * minute),
  });

  expect(currentTime(state, noon)).toMatchObject({ of: 'round', rest: minute });
});

it('WRK-02 AK1: with a round without limit should look at the timer', () => {
  const round = { ...runningRound(minute), endsAt: null, durationMs: null };
  const timer = runningTimer(3 * minute);

  expect(currentTime(workshopState({ round, timer }), noon)).toMatchObject({
    of: 'timer',
    rest: 3 * minute,
  });
  expect(currentTime(workshopState({ round }), noon)).toMatchObject({ of: 'round', rest: null });
});

it('WRK-03 AK1: with a vote that goes on for days should look at the timer first', () => {
  const state = workshopState({ vote: openVote(3 * 24 * 60 * minute), timer: pausedTimer(minute) });

  expect(currentTime(state, noon)).toMatchObject({ of: 'timer', rest: minute });
});

it('with only a vote should look at its time', () => {
  const state = workshopState({ vote: openVote(2 * minute) });

  expect(currentTime(state, noon)).toMatchObject({ of: 'vote', rest: 2 * minute });
});

it('with a round whose notes are shown should look at the timer', () => {
  const round = { ...runningRound(minute), shownAt: new Date(noon).toISOString() };
  const state = workshopState({ round, timer: runningTimer(3 * minute) });

  expect(currentTime(state, noon + 1)).toMatchObject({ of: 'timer' });
});

it('with a closed vote should have no time', () => {
  const vote = { ...openVote(minute), result: { ranking: [], voters: 0 } };

  expect(currentTime(workshopState({ vote }), noon)).toBeNull();
});

it.each([
  ['a part of a second', look({ rest: 61_250 }), 250],
  ['a full second', look({ rest: 61_000 }), 1000],
  ['a pause', look({ isPaused: true }), null],
  ['the time over', look({ rest: 0 }), null],
  ['no limit', look({ rest: null }), null],
  ['no time', null, null],
])('with %s should know when the display changes', (_case, time, expected) => {
  expect(untilNextSecond(time)).toBe(expected);
});

it.each([
  ['a new timer', null, look(), 'started'],
  ['a new timer after an old one', look({ rest: 0 }), look({ endsAt: 'later' }), 'started'],
  ['a timer that is back after a round', look({ of: 'round', rest: 0 }), look(), null],
  ['a round after a timer', look(), look({ of: 'round' }), 'started'],
  ['the last minute', look({ rest: 60_400 }), look({ rest: 59_900 }), 'one_minute'],
  ['the end', look({ rest: 300 }), look({ rest: 0 }), 'over'],
  ['a timer ended by hand', look(), look({ endsAt: 'now', rest: 0 }), 'over'],
  ['a pause ended by hand', look({ isPaused: true }), look({ rest: 0 }), 'over'],
  ['another second', look({ rest: 90_000 }), look({ rest: 89_000 }), null],
  ['one more minute', look({ rest: 30_000 }), look({ endsAt: 'later', rest: 90_000 }), null],
  ['a shorter time', look(), look({ endsAt: 'sooner', rest: 20_000 }), null],
  ['a timer taken away', look(), null, null],
  ['the time still over', look({ rest: 0 }), look({ rest: 0 }), null],
  ['a new timer that is paused already', null, look({ isPaused: true, endsAt: null }), null],
  ['the limit taken away', look(), look({ rest: null }), null],
  ['a pause that goes on', look({ endsAt: null }), look({ endsAt: null, rest: minute }), null],
] as const)('BAR-05 AK3: with %s should know what to say', (_case, before, after, expected) => {
  expect(momentBetween(before, after)).toBe(expected);
});
