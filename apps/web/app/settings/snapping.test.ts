import { completePreferences } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { gridFor, withGridStep } from './snapping';

it.each([
  ['off', null],
  ['fine', { size: 10 }],
  ['medium', { size: 20 }],
  ['coarse', { size: 50 }],
] as const)('PER-05 AK2: with the grid "%s" should give the engine %j', (choice, grid) => {
  expect(gridFor(choice)).toEqual(grid);
});

const fine = { ...completePreferences(), grid: 'fine' as const };

it('PER-05 AK2: with the grid switched off should keep how fine it was', () => {
  expect(withGridStep(fine, { grid: 'off' })).toEqual({ grid: 'off', gridStep: 'fine' });
});

it('PER-05 AK2: with another width chosen should keep that one', () => {
  expect(withGridStep(fine, { grid: 'coarse' })).toEqual({ grid: 'coarse', gridStep: 'coarse' });
});

it('PER-05 AK2: with the grid switched off a second time should still know the width', () => {
  const off = { ...fine, grid: 'off' as const, gridStep: 'fine' as const };

  expect({ ...off, ...withGridStep(off, { grid: 'off' }) }.gridStep).toBe('fine');
});

it('with a change of something else should add nothing', () => {
  expect(withGridStep(fine, { wheel: 'zoom' })).toEqual({ wheel: 'zoom' });
});
