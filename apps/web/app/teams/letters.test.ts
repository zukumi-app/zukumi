import { expect, it } from 'vitest';
import { lettersOf } from './letters';

it.each([
  ['Garten', 'Ga'],
  ['Haus und Technik', 'HT'],
  ['öffentlichkeitsarbeit', 'Öf'],
  ['  repair   corner ', 'RC'],
  ['X', 'X'],
  ['3D printing', '3P'],
  // A flag and a letter with a separate accent count as one sign each.
  ['🇪🇺 e\u0301quipe', '🇪🇺E\u0301'],
  ['', ''],
])('ZUG-07 AK5: with the name "%s" should begin with "%s"', (name, letters) => {
  expect(lettersOf(name)).toBe(letters);
});
