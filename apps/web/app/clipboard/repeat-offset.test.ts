import type { Rect } from '@zukumi/model';
import { expect, it } from 'vitest';
import { besideOthers, nextOffset } from './repeat-offset';

const last = { original: 'a', copy: 'b' };
const at =
  (places: Record<string, readonly [number, number]>) =>
  (id: string): Rect | null => {
    const [x, y] = places[id] ?? [];
    return x === undefined || y === undefined ? null : { x, y, width: 100, height: 50 };
  };

it('ZFL-16 AK1: with a first copy should lie a little beside the original', () => {
  expect(nextOffset(null, ['a'], at({ a: [0, 0] }))).toEqual({ x: 20, y: 20 });
});

it('ZFL-16 AK1: with the last copy moved and copied again should repeat the distance', () => {
  expect(nextOffset(last, ['b'], at({ a: [0, 0], b: [200, 0] }))).toEqual({ x: 200, y: 0 });
});

it.each([
  ['something else selected', ['c'], { a: [0, 0], b: [200, 0], c: [50, 50] }],
  ['the original gone', ['b'], { b: [200, 0] }],
  ['the copy moved back onto the original', ['b'], { a: [0, 0], b: [0, 0] }],
] as const)('ZFL-16 AK1: with %s should begin anew', (_case, selected, places) => {
  expect(nextOffset(last, selected, at(places))).toEqual({ x: 20, y: 20 });
});

const copy = { x: 0, y: 0, width: 100, height: 50 };

it('ZFL-16 AK2: with the same place pasted to again should lie further on each time', () => {
  const others = [copy, { ...copy, x: 20, y: 20 }];

  expect(besideOthers(copy, { x: 0, y: 0 }, others)).toEqual({ x: 40, y: 40 });
});

it('ZFL-16 AK2: with a free place, or something of another size there, should stay', () => {
  expect(besideOthers(copy, { x: 300, y: 0 }, [copy])).toEqual({ x: 300, y: 0 });
  expect(besideOthers(copy, { x: 0, y: 0 }, [{ ...copy, width: 400 }])).toEqual({ x: 0, y: 0 });
});
