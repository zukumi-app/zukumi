import { expect, it } from 'vitest';
import { initialsOf } from './initials';

it.each([
  ['Mira Sandhoff', 'MS'],
  ['Ada', 'A'],
  ['Jonas van der Berg', 'JB'],
  ['élise  martin', 'ÉM'],
  ['Kim (Design) Lang', 'KL'],
  ['田中 太郎', '田太'],
  ['  ', ''],
  ['42', ''],
  [null, ''],
])('WRK-09 AK4: with the name %s should show %s', (name, initials) => {
  expect(initialsOf(name)).toBe(initials);
});
