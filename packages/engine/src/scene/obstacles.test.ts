import type { Rect } from '@zukumi/model';
import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { intersects } from '../geometry.ts';
import { Obstacles } from './obstacles.ts';

const seed = 20_261_225;
const place = fc.integer({ min: -4000, max: 4000 });
const length = fc.oneof(
  { weight: 5, arbitrary: fc.integer({ min: 1, max: 600 }) },
  { weight: 1, arbitrary: fc.integer({ min: 5000, max: 100_000 }) },
);
const rectangle: fc.Arbitrary<Rect> = fc.record({
  x: place,
  y: place,
  width: length,
  height: length,
});

it('OBJ-04 AK1, Q-01: with any objects should find the same in an area as going through all of them', async () => {
  await fc.assert(
    fc.property(fc.array(rectangle, { maxLength: 60 }), rectangle, (rects, area) => {
      const all = rects.map((rect, index) => ({ id: String(index), rect }));

      const found = new Obstacles(all).within(area).map(({ id }) => id);

      expect(found).toEqual(all.filter(({ rect }) => intersects(rect, area)).map(({ id }) => id));
    }),
    { seed },
  );
});
