import { expect, it } from 'vitest';
import { mayRename } from './may-rename';

it.each([
  ['view', false, false],
  ['comment', false, false],
  ['edit', false, true],
  ['full', false, true],
  // The administration only looks.
  ['full', true, false],
] as const)(
  'BRD-01: with the right "%s" and a visit %s should allow renaming: %s',
  (right, isVisit, expected) => {
    expect(mayRename({ right, isVisit })).toBe(expected);
  },
);
