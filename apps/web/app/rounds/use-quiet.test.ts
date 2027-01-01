import { readingMs } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef } from 'vue';
import { runIn } from '../board/test-support';
import type { RoundMoment } from './round-moment';
import { openRound } from './test-support';
import { useQuiet } from './use-quiet';

beforeEach(() => {
  vi.useFakeTimers();
  return () => {
    vi.useRealTimers();
  };
});

const inPhase = (phase: RoundMoment['phase']): RoundMoment => ({
  round: openRound(),
  phase,
  count: null,
  isOverdue: false,
});

async function leave(phase: RoundMoment['phase']) {
  const moment = shallowRef<RoundMoment | null>(inPhase(phase));
  const isQuiet = runIn(effectScope(), () => useQuiet(moment));
  moment.value = null;
  await nextTick();
  return { moment, isQuiet };
}

it.each(['countdown', 'revealing'] as const)(
  'WRK-06 AK5: with the notes revealed after the phase %s should leave the board to the texts',
  async (phase) => {
    const { isQuiet } = await leave(phase);

    expect(isQuiet.value).toBe(true);
  },
);

it('WRK-06 AK5: with everybody having had time to read should let the next steps appear', async () => {
  const { isQuiet } = await leave('revealing');

  vi.advanceTimersByTime(readingMs);

  expect(isQuiet.value).toBe(false);
});

it('with a round gone while everybody writes should not wait', async () => {
  const { isQuiet } = await leave('running');

  expect(isQuiet.value).toBe(false);
});

it('with another round begun meanwhile should not wait any more', async () => {
  const { moment, isQuiet } = await leave('revealing');

  moment.value = inPhase('announced');
  await nextTick();

  expect(isQuiet.value).toBe(false);
});

it('with the board opened after the reveal should not wait', () => {
  const isQuiet = runIn(effectScope(), () => useQuiet(shallowRef(null)));

  expect(isQuiet.value).toBe(false);
});
