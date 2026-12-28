import { expect, expectTypeOf, it } from 'vitest';
import { hasName, keysOf, pairsOf, recordOf, without } from './typed-object.ts';

const sides = { left: 1, right: 2 };

it.each([
  ['left', true],
  ['top', false],
  ['toString', false],
])('with the name %s should tell whether the object has it', (name, isThere) => {
  expect(hasName(sides, name)).toBe(isThere);
});

it('with an object should list its names in their order', () => {
  expectTypeOf(keysOf(sides)).toEqualTypeOf<('left' | 'right')[]>();
  expect(keysOf(sides)).toEqual(['left', 'right']);
});

it('with an object should list its names with their values', () => {
  expect(pairsOf(sides)).toEqual([
    ['left', 1],
    ['right', 2],
  ]);
});

it('with names should give each of them a value', () => {
  const lengths = recordOf(['left', 'right'], (name) => name.length);

  expectTypeOf(lengths).toEqualTypeOf<Record<'left' | 'right', number>>();
  expect(lengths).toEqual({ left: 4, right: 5 });
});

it('without some names should leave the others and the original as they are', () => {
  const rest = without(sides, 'left');

  expectTypeOf(rest).toEqualTypeOf<Omit<typeof sides, 'left'>>();
  expect(rest).toEqual({ right: 2 });
  expect(sides).toEqual({ left: 1, right: 2 });
});
