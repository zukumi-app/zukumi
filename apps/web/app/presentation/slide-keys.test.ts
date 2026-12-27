import { expect, it } from 'vitest';
import { slideActionOf } from './slide-keys';

it.each([
  ['escape on the full screen', 'end', true, 'leave_full_screen'],
  ['escape without the full screen', 'end', false, 'end'],
  ['a key to turn the page on the full screen', 'next', true, 'next'],
] as const)(
  'WRK-11 AK5: with %s should do so for the presenter',
  (_case, key, isFull, expected) => {
    expect(slideActionOf(key, { isFull, isPresenting: true })).toBe(expected);
  },
);

it.each([
  ['escape on the full screen', 'end', true, 'leave_full_screen'],
  ['escape without the full screen', 'end', false, null],
  ['a key to turn the page', 'next', true, null],
] as const)(
  'WRK-11 AK5: with %s should not turn or end for the audience',
  (_case, key, isFull, expected) => {
    expect(slideActionOf(key, { isFull, isPresenting: false })).toBe(expected);
  },
);
