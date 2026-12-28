import { expect, it } from 'vitest';
import { kinds } from './kinds/index.ts';
import { compareFrames, type ObjectOf } from './objects.ts';
import { testId } from './test-support/factories.ts';

function frameAt(position: string, id: string): ObjectOf<'frame'> {
  const props = { ...kinds.frame.defaults(), x: 0, y: 0, order: 'V00000', position };
  return { id, kind: 'frame', props, texts: {}, createdSeq: 0, changedSeqs: {} };
}

it('with positions of different length should go by the position before the id', () => {
  const [first, second] = [frameAt('V00000', testId(2)), frameAt('V00000V', testId(1))];

  expect([second, first].toSorted(compareFrames)).toEqual([first, second]);
});

it('with equal positions should let the id decide', () => {
  const [first, second] = [frameAt('V00000', testId(1)), frameAt('V00000', testId(2))];

  expect([second, first].toSorted(compareFrames)).toEqual([first, second]);
  expect(compareFrames(first, first)).toBe(0);
});
