import type { WorkshopState } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { effectScope, shallowRef } from 'vue';
import { ServerClock } from '../workshop/server-clock';
import { workshopState } from '../workshop/test-support';
import { openRound } from './test-support';
import { useRound } from './use-round';

const changed = vi.fn<Parameters<typeof useRound>[2]>();

beforeEach(() => {
  vi.useFakeTimers();
  changed.mockClear();
  return () => {
    vi.useRealTimers();
  };
});

const later = (milliseconds: number) => new Date(Date.now() + milliseconds).toISOString();

function follow(state: WorkshopState | null) {
  const current = shallowRef(state);
  const scope = effectScope();
  const moment = scope.run(() => useRound(current, new ServerClock(), changed));
  return { current, scope, moment };
}

it('WRK-06 AK2: with time passing should tell every phase once and in order', () => {
  follow(workshopState({ round: openRound({ startsAt: later(5_000), endsAt: later(10_000) }) }));

  vi.advanceTimersByTime(20_000);

  expect(changed.mock.calls).toEqual([
    ['announced', null],
    ['running', 'announced'],
    ['countdown', 'running'],
    ['revealing', 'countdown'],
  ]);
});

it('with the end of the round should tell that it is over', () => {
  const round = openRound({ endsAt: later(0) });
  const { current, moment } = follow(workshopState({ round }));
  vi.advanceTimersByTime(6_000);

  current.value = workshopState({ round: { ...round, shownAt: later(1_000) } });
  vi.advanceTimersByTime(1_000);

  expect(changed).toHaveBeenLastCalledWith(null, 'revealing');
  expect(moment?.value).toBeNull();
});

it('with the countdown stopped should tell that writing goes on', () => {
  const round = openRound({ endsAt: later(0) });
  const { current } = follow(workshopState({ round }));

  current.value = workshopState({ round: { ...round, endsAt: null } });

  expect(changed).toHaveBeenLastCalledWith('running', 'countdown');
});

it('with the page left should tell nothing any more', () => {
  const { scope } = follow(workshopState({ round: openRound({ endsAt: later(1_000) }) }));
  scope.stop();

  vi.advanceTimersByTime(5_000);

  expect(changed).toHaveBeenCalledExactlyOnceWith('running', null);
});
