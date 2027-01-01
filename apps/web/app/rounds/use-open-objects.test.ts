import { runIn } from '~/board/test-support';
import type { Tool } from '@zukumi/engine';
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue';
import { afterEach, expect, it, vi } from 'vitest';
import type { RoundMoment } from './round-moment';
import { openRound } from './test-support';
import { useOpenObjects } from './use-open-objects';

let scope: EffectScope | undefined;
afterEach(() => scope?.stop());

function inPhase(phase: RoundMoment['phase'], id = 'round'): RoundMoment {
  return { round: openRound({ id }), phase, count: null, isOverdue: false };
}

function open(first: RoundMoment | null) {
  const [moment, tool, tell] = [shallowRef(first), shallowRef<Tool>('select'), vi.fn<() => void>()];
  scope = effectScope();
  const { added } = runIn(scope, () =>
    useOpenObjects({ moment: () => moment.value, tool: () => tool.value, tell }),
  );
  return { moment, tool, tell, added };
}

it.each<Tool>(['text', 'shape', 'stroke'])(
  'WRK-04 AK8: with the tool %s chosen during a round should say that everybody sees it',
  async (chosen) => {
    const { tool, tell } = open(inPhase('running'));

    tool.value = chosen;
    await nextTick();

    expect(tell).toHaveBeenCalledTimes(1);
  },
);

it.each<Tool>(['note', 'hand', 'comment'])(
  'WRK-04 AK8: with the tool %s chosen during a round should say nothing',
  async (chosen) => {
    const { tool, tell } = open(inPhase('running'));

    tool.value = chosen;
    await nextTick();

    expect(tell).not.toHaveBeenCalled();
  },
);

it('WRK-04 AK8: with an object added without a tool should say it as well', () => {
  const { tell, added } = open(inPhase('running'));

  added();

  expect(tell).toHaveBeenCalledTimes(1);
});

it('WRK-04 AK8: with more objects in the same round should not say it again', async () => {
  const { tool, tell, added } = open(inPhase('running'));
  tool.value = 'text';
  await nextTick();

  added();

  expect(tell).toHaveBeenCalledTimes(1);
});

it('WRK-04 AK8: with the next round should say it again', () => {
  const { moment, tell, added } = open(inPhase('running'));
  added();
  moment.value = inPhase('running', 'next');

  added();

  expect(tell).toHaveBeenCalledTimes(2);
});

it.each([null, inPhase('announced')])('with nothing hidden yet should say nothing', (moment) => {
  const { tell, added } = open(moment);

  added();

  expect(tell).not.toHaveBeenCalled();
});
