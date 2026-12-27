import { expect, it } from 'vitest';
import { intersects } from '../geometry.ts';
import { blockPlaces } from './places.ts';

const note = { width: 200, height: 200 };
const middle = { x: 0, y: 0 };

it('NOT-06 AK3: with eight notes should fill a row of six and begin the next one', () => {
  const places = blockPlaces(middle, note, 8, []);

  const [first = middle, second, , , , sixth, seventh] = places;
  expect(second).toEqual({ x: first.x + 220, y: first.y });
  expect(sixth).toEqual({ x: first.x + 1_100, y: first.y });
  expect(seventh).toEqual({ x: first.x, y: first.y + 220 });
});

it('NOT-06 AK3: with a free board should centre the block around the point', () => {
  expect(blockPlaces(middle, note, 2, [])).toEqual([
    { x: -210, y: -100 },
    { x: 10, y: -100 },
  ]);
});

it('NOT-06 AK3, NOT-10 AK3: with taken places should cover none of them', () => {
  const taken = [
    { x: -100, y: -100, width: 300, height: 300 },
    { x: 500, y: 0, width: 200, height: 200 },
  ];

  const places = blockPlaces(middle, note, 12, taken).map((place) => ({ ...place, ...note }));

  expect(places.filter((place) => taken.some((other) => intersects(place, other)))).toEqual([]);
});

it('with no notes should need no places', () => {
  expect(blockPlaces(middle, note, 0, [])).toEqual([]);
});
