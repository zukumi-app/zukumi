import { runIn } from '~/board/test-support';
import { readingMs, type Incognito, type WorkshopState } from '@zukumi/model/service';
import { effectScope, shallowRef, type EffectScope, type ShallowRef } from 'vue';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { minute, runningRound, workshopState } from '../workshop/test-support';
import { useIncognito } from './use-incognito';

let scope: EffectScope;
let state: ShallowRef<WorkshopState | null>;

beforeEach(() => {
  vi.useFakeTimers();
  scope = effectScope();
});

afterEach(() => {
  scope.stop();
  vi.useRealTimers();
});

function incognito(changes: Partial<Incognito> = {}): Incognito {
  return {
    ...{ round: 'round', center: { x: 1, y: 2 } },
    ...{ startsAt: new Date(Date.now() + 5_000).toISOString(), endsAt: null },
    ...changes,
  };
}

function open(mode: Incognito | null) {
  state = shallowRef<WorkshopState | null>(workshopState({ incognito: mode }));
  const clock = { at: (time: number) => time };
  return runIn(scope, () => useIncognito(state, clock));
}

it('WRK-04 AK13: with a round announced should begin when it starts', () => {
  const shown = open(incognito());
  const before = shown.value;

  vi.advanceTimersByTime(5_000);

  expect([before, shown.value?.round]).toEqual([null, 'round']);
});

it('WRK-04 AK14: with everybody having had time to read should end by itself', () => {
  const now = new Date().toISOString();
  const endsAt = new Date(Date.now() + readingMs).toISOString();
  const shown = open(incognito({ startsAt: now, endsAt }));

  vi.advanceTimersByTime(readingMs - 1);
  const before = shown.value?.round;
  vi.advanceTimersByTime(1);

  expect([before, shown.value]).toEqual(['round', null]);
});

it('WRK-04 AK14: with the page loaded again after the reveal should end at the same moment as for the others', () => {
  const startsAt = new Date(Date.now() - 60_000).toISOString();
  const endsAt = new Date(Date.now() + 1_000).toISOString();
  const shown = open(incognito({ startsAt, endsAt }));
  const before = shown.value?.round;

  vi.advanceTimersByTime(1_000);

  expect([before, shown.value]).toEqual(['round', null]);
});

it('WRK-04 AK14: with the server telling that it is over should show everything at once', () => {
  const shown = open(incognito({ startsAt: new Date().toISOString() }));

  state.value = workshopState({ incognito: null });

  expect(shown.value).toBeNull();
});

it.each([
  ['withheld', 'next'],
  ['shown', undefined],
] as const)(
  'WRK-04 AK15: with the next round beginning with names %s should take over its rule',
  (names, expected) => {
    const startsAt = new Date(Date.now() + 5_000).toISOString();
    const shown = open(incognito({ startsAt: new Date().toISOString(), unnamedBy: 'first' }));
    const round = { ...runningRound(minute), id: 'next', names, startsAt };
    state.value = { ...workshopState(state.value ?? {}), round };
    const before = shown.value?.unnamedBy;

    vi.advanceTimersByTime(5_000);

    expect([before, shown.value?.unnamedBy]).toEqual(['first', expected]);
  },
);

it('with another change of the workshop should stay the same', () => {
  const mode = incognito({ startsAt: new Date().toISOString() });
  const shown = open(mode);
  const before = shown.value;

  state.value = workshopState({ incognito: { ...mode }, brief: 'Go on' });

  expect(shown.value).toBe(before);
});
