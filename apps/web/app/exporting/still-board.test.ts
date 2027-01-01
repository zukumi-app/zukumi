import type { BoardObject } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject, viewOf, withTexts } from '../board/test-support';
import { hasLost, isOutdated, remainingOf, stillNow } from './still-board';

const card = boardObject('card', {}, { id: 'card' });
const note = boardObject('note', {}, { id: 'note' });
const later = boardObject('note', {}, { id: 'later' });
const endAt = (object: string | null, x: number) => ({ object, anchor: null, x, y: 0 });
const connectorTo = (object: string | null, x: number): BoardObject =>
  boardObject('connector', { start: endAt('card', 0), end: endAt(object, x) }, { id: 'line' });

it.each([
  ['nothing different', [card, note], true, false],
  ['a text changed', [withTexts(card, { text: 'Later' }), note], true, false],
  ['something added', [card, note, later], true, false],
  ['something hidden', [card], true, true],
  ['names protected', [card, note], false, true],
])('WRK-13 AK2: with %s should say whether it may be shown', (_event, now, mayName, expected) => {
  const still = stillNow(viewOf(card, note), true);

  expect(isOutdated(still, viewOf(...now), mayName)).toBe(expected);
});

it('WRK-04 AK14: with names allowed only afterwards should still be fit to be shown', () => {
  const still = stillNow(viewOf(card), false);

  expect(isOutdated(still, viewOf(card), true)).toBe(false);
});

it('WRK-13 AK2: with a connector at a later object that is hidden as well should let go of its place', () => {
  const still = stillNow(viewOf(card, note, connectorTo('note', 10)), true);
  const moved = remainingOf(still, viewOf(card, later, connectorTo('later', 700)), true);
  const now = viewOf(card, connectorTo(null, 0));

  const isLost = hasLost(moved, now);

  expect(moved.view.get('line')?.props).toMatchObject({ end: endAt('later', 700) });
  expect(isLost).toBe(true);
  const left = remainingOf(moved, now, true);
  expect(left.view.get('line')?.props).toMatchObject({ end: endAt(null, 0) });
  expect(hasLost(left, now)).toBe(false);
});
