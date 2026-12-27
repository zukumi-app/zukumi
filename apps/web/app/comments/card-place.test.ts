import { expect, it } from 'vitest';
import { cardPlace } from './card-place';

const card = { width: 320, height: 200 };
const canvas = { x: 0, y: 0, width: 1000, height: 600 };

it.each([
  ['room on the right', { x: 300, y: 300 }, { x: 340, y: 272 }],
  ['no room on the right', { x: 900, y: 300 }, { x: 572, y: 272 }],
  ['the pin near the lower edge', { x: 300, y: 590 }, { x: 340, y: 388 }],
  ['the pin above the canvas', { x: 300, y: -400 }, { x: 340, y: 12 }],
  ['the pin left of the canvas', { x: -900, y: 300 }, { x: 12, y: 272 }],
  ['the pin right of the canvas', { x: 4000, y: 300 }, { x: 668, y: 272 }],
])('ZUS-07 AK1: with %s should stand close by and within the canvas', (_case, tip, place) => {
  expect(cardPlace(tip, card, canvas)).toEqual(place);
});

it('with a canvas narrower than the card and its pin should begin at the edge', () => {
  expect(cardPlace({ x: 200, y: 300 }, card, { ...canvas, width: 340 }).x).toBe(12);
});

it('with a panel on the left should not lie over it', () => {
  const beside = { ...canvas, x: 360, width: 640 };

  expect(cardPlace({ x: 380, y: 300 }, card, beside).x).toBe(420);
  expect(cardPlace({ x: 100, y: 300 }, card, beside).x).toBe(372);
});
