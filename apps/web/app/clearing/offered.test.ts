import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { newId } from '../connection/test-support';
import { canBeCleared } from './offered';

it.each([
  ['a note', boardObject('note'), true],
  ['a locked note', boardObject('note', { locked: true }), false],
  ['a protected note', boardObject('note', { protected: true }), false],
  ['a locked frame, because of what it holds', boardObject('frame', { locked: true }), true],
  ['locked lanes, because of what they hold', boardObject('lanes', { locked: true }), true],
  ['a card', boardObject('card'), true],
  ['a table', boardObject('table'), true],
  ['a free text', boardObject('text'), false],
  ['a connector', boardObject('connector'), false],
  ['a shape nobody takes care of', boardObject('shape'), false],
  ['a shape somebody takes care of', boardObject('shape', { assignee: newId() }), true],
  ['a frame with hidden contents', boardObject('frame', { isVeiled: true }), false],
])('WRK-14 AK3: with %s should say whether it can be cleared', (_case, object, isOffered) => {
  expect(canBeCleared(object)).toBe(isOffered);
});
