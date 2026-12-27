import { expect, it } from 'vitest';
import { positionOf, positionOffset } from './position';

const moved = { x: 10.4, y: -20.6, width: 100, height: 50 };

it('ZFL-05 AK4: with a position entered should move the upper left corner there', () => {
  const offset = positionOffset(moved, { x: 300, y: 80 });

  expect(offset).toEqual({ x: 290, y: 101 });
});

it('ZFL-05 AK4: with the shown position left as it is should move nothing', () => {
  const offset = positionOffset(moved, positionOf(moved));

  expect(offset).toEqual({ x: 0, y: 0 });
});
