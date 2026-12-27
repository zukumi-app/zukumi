import { expect, it, vi } from 'vitest';
import { mountSetup } from '../board/test-support';
import { isMotionReduced, useReducedMotion } from './motion';

it.each([
  ['system', true, true],
  ['system', false, false],
  ['reduced', false, true],
  ['full', true, false],
] as const)(
  'PER-05 AK3: with "%s" chosen and the system reducing motion: %s, should reduce it: %s',
  (choice, systemReduces, isReduced) => {
    expect(isMotionReduced(choice, systemReduces)).toBe(isReduced);
  },
);

it('PER-05 AK3: with the system changing its mind should follow at once, until the board is left', () => {
  const system = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('matchMedia', () => system);
  const { result: isReduced, unmount } = mountSetup(() => useReducedMotion(() => 'system'));
  const answers = [isReduced.value];

  system.matches = true;
  system.dispatchEvent(new Event('change'));
  answers.push(isReduced.value);
  unmount();
  system.matches = false;
  system.dispatchEvent(new Event('change'));
  answers.push(isReduced.value);

  expect(answers).toEqual([false, true, true]);
  vi.unstubAllGlobals();
});
