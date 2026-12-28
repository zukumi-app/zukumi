import { runIn } from '~/board/test-support';
import type { Incognito, WorkshopState } from '@zukumi/model/service';
import { effectScope, shallowRef, type EffectScope, type ShallowRef } from 'vue';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { workshopState } from '../workshop/test-support';
import { useIncognito } from './use-incognito';

const day = 24 * 60 * 60 * 1000;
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

it('WRK-04 AK14: with nobody turning it off should end by itself', () => {
  const now = new Date().toISOString();
  const endsAt = new Date(Date.now() + day).toISOString();
  const shown = open(incognito({ startsAt: now, endsAt }));

  vi.advanceTimersByTime(day - 1);
  const before = shown.value?.round;
  vi.advanceTimersByTime(1);

  expect([before, shown.value]).toEqual(['round', null]);
});

it('WRK-04 AK14: with the mode turned off should show everything at once', () => {
  const shown = open(incognito({ startsAt: new Date().toISOString() }));

  state.value = workshopState({ incognito: null });

  expect(shown.value).toBeNull();
});

it('with another change of the workshop should stay the same', () => {
  const mode = incognito({ startsAt: new Date().toISOString() });
  const shown = open(mode);
  const before = shown.value;

  state.value = workshopState({ incognito: { ...mode }, brief: 'Go on' });

  expect(shown.value).toBe(before);
});
