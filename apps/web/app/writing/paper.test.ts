import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { isOnPaper } from './paper';

it.each([
  ['a note', boardObject('note'), true],
  ['a card', boardObject('card'), true],
  ['a filled shape', boardObject('shape', { fill: 'mint' }), true],
  ['a shape without a fill', boardObject('shape', { fill: 'none' }), false],
  ['a free text', boardObject('text'), false],
])('OBJ-01 AK3: with %s should offer the colours that the text will have there', (...given) => {
  const [, object, expected] = given;

  expect(isOnPaper(object)).toBe(expected);
});
