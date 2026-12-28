import type { WorkshopState } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { effectScope, shallowRef, type ComputedRef, type EffectScope } from 'vue';
import type { Moment } from './current-time';
import { ServerClock } from './server-clock';
import type { StripContent } from './strip';
import { minute, noon, openVote, runningRound, runningTimer, workshopState } from './test-support';
import { useStrip } from './use-strip';

const happened = vi.fn<(moment: Moment) => void>();
const state = shallowRef<WorkshopState | null>(null);
let scope: EffectScope;

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
  happened.mockReset();
  state.value = null;
  scope = effectScope();
  return () => {
    scope.stop();
    vi.useRealTimers();
  };
});

function open(clock = new ServerClock()): ComputedRef<StripContent | null> {
  const strip = scope.run(() => useStrip(state, clock, happened));
  if (strip === undefined) throw new Error('The scope has ended');
  return strip;
}

it('WRK-03 AK2: with a running timer should count every second', () => {
  state.value = workshopState({ timer: runningTimer(5 * minute) });
  const strip = open();

  vi.advanceTimersByTime(3_000);

  expect(strip.value?.time?.rest).toBe(5 * minute - 3_000);
});

it('WRK-03 AK2: with a device that is a minute ahead should show the time of the server', () => {
  const clock = new ServerClock();
  clock.observe(new Date(noon - minute).toISOString(), noon);
  state.value = workshopState({ timer: runningTimer(5 * minute) });

  expect(open(clock).value?.time?.rest).toBe(6 * minute);
});

it('BAR-05 AK3: with a timer from start to end should report each moment once', () => {
  state.value = workshopState();
  open();
  state.value = workshopState({ timer: runningTimer(2 * minute) });

  vi.advanceTimersByTime(3 * minute);

  expect(happened.mock.calls).toEqual([['started'], ['one_minute'], ['over']]);
});

it('BAR-05 AK3: with the last minute of a round should report it once', () => {
  state.value = workshopState({ round: runningRound(2 * minute) });
  open();

  vi.advanceTimersByTime(1.5 * minute);

  expect(happened.mock.calls).toEqual([['one_minute']]);
});

it('BAR-05 AK3: with a round of one minute should not talk over its start with the last minute', () => {
  const startsAt = new Date(noon + 5_000).toISOString();
  state.value = workshopState({
    round: { ...runningRound(minute + 5_000), durationMs: minute, startsAt },
  });
  const strip = open();
  const before = strip.value?.time?.rest;

  vi.advanceTimersByTime(10_000);

  expect(happened).not.toHaveBeenCalled();
  expect([before, strip.value?.time?.rest]).toEqual([minute, minute - 5_000]);
});

it('WRK-06 AK5: with the notes shown should say nothing about the round any more, without waiting for the server', () => {
  const shownAt = new Date(noon + 1_000).toISOString();
  state.value = workshopState({ round: { ...runningRound(0), shownAt } });
  const strip = open();
  const before = strip.value?.activity;

  vi.advanceTimersByTime(1_000);

  expect(before).toBe('hidden');
  expect(strip.value).toBeNull();
});

it('with a timer that was over before the board was opened should stay quiet', () => {
  state.value = workshopState({ timer: runningTimer(0, minute) });

  open();

  expect(happened).not.toHaveBeenCalled();
});

it('with the page closed should stop counting', () => {
  state.value = workshopState({ timer: runningTimer(minute) });
  open();

  scope.stop();

  expect(vi.getTimerCount()).toBe(0);
});

it('WRK-07 AK10: with a vote over days should count down once only three hours are left', () => {
  const day = 24 * 60 * minute;
  state.value = workshopState({ vote: openVote(2 * day) });
  const strip = open();
  const before = strip.value;

  vi.advanceTimersByTime(2 * day - 180 * minute);

  expect(before).toBeNull();
  expect(strip.value?.time?.rest).toBe(180 * minute);
});

it('with no workshop yet should show nothing and wait for nothing', () => {
  const strip = open();

  expect(strip.value).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});
