import { beforeEach, expect, it, vi } from 'vitest';
import { mayCopy } from './may-copy';
import { meOf, signedIn } from '../session/test-support';

vi.mock(import('~/session/session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});

const board = { isVisit: false, right: 'view', exportRight: 'view' } as const;

beforeEach(() => {
  signedIn.value = meOf({ role: 'member' });
});

it('BRD-04 AK1: with the export open to everybody should offer a copy to whoever sees the board', () => {
  expect(mayCopy(board)).toBe(true);
});

it.each([
  ['view', false],
  ['comment', false],
  ['edit', true],
  ['full', true],
] as const)(
  'ZUG-11 AK2: with the export limited to editing and the right to %s should answer %s to a copy',
  (right, expected) => {
    expect(mayCopy({ ...board, right, exportRight: 'edit' })).toBe(expected);
  },
);

it('ZUG-10 AK5: with a visit of the administration should offer no copy', () => {
  expect(mayCopy({ ...board, right: 'edit', isVisit: true })).toBe(false);
});

it.each(['guest', 'link_guest'] as const)(
  'BRD-04 AK1: with the role %s should offer no copy',
  (role) => {
    signedIn.value = meOf({ role });

    expect(mayCopy({ ...board, right: 'edit' })).toBe(false);
  },
);
