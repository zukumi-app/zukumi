import { expect, it } from 'vitest';
import { firstName } from './figure';

it.each([
  ['Mira Sandhoff', 'Mira'],
  ['  Jonas  Perlich ', 'Jonas'],
  ['Aylin', 'Aylin'],
])('with the name "%s" should greet "%s"', (name, first) => {
  expect(firstName(name)).toBe(first);
});
