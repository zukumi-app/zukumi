import { expect, it } from 'vitest';
import { coats, figureLook, hats } from './figure-look.ts';
import { testId } from './test-support/factories.ts';

it('WRK-09 AK4: with the same person should always give the same figure', () => {
  const [first, second] = [figureLook(testId(1)), figureLook(testId(1))];

  expect(first).toEqual(second);
});

it('WRK-09 AK4: with many people should use every hat and every coat', () => {
  const looks = Array.from({ length: 200 }, (_, index) => figureLook(testId(index)));

  expect(new Set(looks.map(({ hat }) => hat)).size).toBe(hats.length);
  expect(new Set(looks.map(({ coat }) => coat)).size).toBe(coats.length);
});
