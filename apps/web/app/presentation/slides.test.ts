import { expect, it } from 'vitest';
import { slideAfter } from './slides';

const slides = [
  { id: 'a', name: 'Start' },
  { id: 'b', name: 'Ideas' },
  { id: 'c', name: 'Next steps' },
];

it.each([
  ['the next', 'a', 1, 'b'],
  ['the previous', 'c', -1, 'b'],
  ['the next at the end', 'c', 1, undefined],
  ['the previous at the start', 'a', -1, undefined],
] as const)(
  'WRK-11 AK5: with %s slide should follow the list',
  (_case, present, step, expected) => {
    expect(slideAfter(slides, present, step, 0)?.id).toBe(expected);
  },
);

it.each([
  [1, 'b'],
  [-1, 'a'],
] as const)(
  'WRK-11 AK1: with the present slide deleted should go on where it was (%s)',
  (step, expected) => {
    expect(slideAfter(slides, 'gone', step, 1)?.id).toBe(expected);
  },
);

it('WRK-11 AK1: with several slides deleted should still lead back to the last one left', () => {
  const [first] = slides;

  expect(slideAfter(slides.slice(0, 1), 'gone', -1, 2)).toBe(first);
});
