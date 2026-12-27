import { expect, it } from 'vitest';
import { gridFor } from './snapping';

it.each([
  ['off', null],
  ['fine', { size: 10 }],
  ['medium', { size: 20 }],
  ['coarse', { size: 50 }],
] as const)('PER-05 AK2: with the grid "%s" should give the engine %j', (choice, grid) => {
  expect(gridFor(choice)).toEqual(grid);
});
