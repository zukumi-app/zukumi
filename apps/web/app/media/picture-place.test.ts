import { kinds } from '@zukumi/model';
import { expect, it } from 'vitest';
import { coveringPart, rowsFrom, startSize } from './picture-place';

const view = { width: 1_000, height: 500 };

it('OBJ-07 AK1: with a small picture should show it as large as it is', () => {
  expect(startSize({ width: 200, height: 100 }, view)).toEqual({ width: 200, height: 100 });
});

it('OBJ-07 AK1: with a large picture should leave room around it', () => {
  expect(startSize({ width: 3_000, height: 1_500 }, view)).toEqual({ width: 300, height: 150 });
});

it('OBJ-07 AK1: with a very narrow picture should keep every side as long as the board needs it', () => {
  expect(startSize({ width: 2_000, height: 2 }, view)).toEqual({ width: 300, height: 1 });
});

it('OBJ-07 AK1: with one picture should put it around the point', () => {
  const place = rowsFrom({ x: 100, y: 100 });

  expect(place({ width: 40, height: 20 })).toEqual({ x: 80, y: 90, width: 40, height: 20 });
});

it('OBJ-07 AK1: with seven pictures should begin a new row below the tallest', () => {
  const place = rowsFrom({ x: 5, y: 5 });
  const heights = [10, 60, 10, 10, 10, 10, 10];

  const boxes = heights.map((height) => place({ width: 10, height }));

  expect(boxes[1]).toMatchObject({ x: 30, y: 0 });
  expect(boxes[6]).toMatchObject({ x: 0, y: 80 });
});

it('OBJ-07 AK2: with other proportions should cut off the same on both sides', () => {
  const part = coveringPart({ width: 400, height: 100 }, { width: 200, height: 100 });

  expect(part).toEqual({ x: 0.25, y: 0, width: 0.5, height: 1 });
});

it.each([
  [
    { width: 1_200, height: 800 },
    { width: 105.7, height: 105.7 },
  ],
  [
    { width: 1_200, height: 800 },
    { width: 164.1, height: 92.306 },
  ],
])(
  'OBJ-07 AK2: with a picture of %o in a frame of %o should stay within the picture',
  (...sizes) => {
    const crop = coveringPart(...sizes);

    expect(kinds.image.changeSchema.safeParse({ crop }).error).toBeUndefined();
  },
);
