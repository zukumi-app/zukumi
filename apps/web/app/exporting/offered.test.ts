import { expect, it } from 'vitest';
import { isExportOffered } from './offered';

it.each([
  ['somebody who may only look at an open board', 'view', 'view', true],
  ['somebody who may only look at a limited board', 'view', 'edit', false],
  ['somebody who may edit a limited board', 'edit', 'edit', true],
  ['somebody without any right', 'none', 'view', false],
] as const)(
  'ZUG-11 AK2: with %s should answer whether the export is offered',
  (_, right, exportRight, isOffered) => {
    expect(isExportOffered(right, { exportRight, isVisit: false })).toBe(isOffered);
  },
);

it('ZUG-11 AK2: with a visit by the administration should offer no export, whatever its right', () => {
  expect(isExportOffered('edit', { exportRight: 'view', isVisit: true })).toBe(false);
});
