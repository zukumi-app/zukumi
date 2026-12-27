import { expect, it } from 'vitest';
import { placeGrip } from './grip-place';

const canvas = { width: 1000, height: 700 };
const selection = { x: 300, y: 200, width: 400, height: 300 };

it('ZFL-08 AK7: with room beside the selection should stand at its upper right corner', () => {
  expect(placeGrip(selection, 24, canvas, [])).toEqual({ x: 720, y: 192 });
});

it('ZFL-08 AK7: with a finger should leave more room for the handle at the corner', () => {
  expect(placeGrip(selection, 44, canvas, []).x).toBe(730);
});

it('ZFL-08 AK7: with a selection larger than the canvas should stay inside', () => {
  const larger = { x: -100, y: -100, width: 1500, height: 1200 };

  expect(placeGrip(larger, 24, canvas, [])).toEqual({ x: 964, y: 12 });
});

it.each([
  ['a panel on the right', { x: 640, y: 0, width: 360, height: 700 }, { x: 604, y: 192 }],
  ['a bar above', { x: 200, y: 150, width: 700, height: 60 }, { x: 720, y: 222 }],
])('ZFL-08 AK7: with %s in the way should stand beside it', (_, obstacle, place) => {
  expect(placeGrip(selection, 24, canvas, [obstacle])).toEqual(place);
});
