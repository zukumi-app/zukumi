import '../test-support.ts';
import { expect, it } from 'vitest';
import type { RouteInput } from './route-input.ts';
import { routeConnector } from './route.ts';
import { lengthOfTip } from './tips.ts';
import { courseOf } from './way.ts';

const input = (values: Partial<RouteInput> = {}): RouteInput => ({
  ...{ start: { x: 0, y: 200 }, startSide: 'right', end: { x: 300, y: 0 }, endSide: 'top' },
  ...{ obstacles: [], route: 'elbow', ...values },
});

const endPieces = (values: Partial<RouteInput>): number[] => {
  const { straights } = courseOf(routeConnector(input(values)));
  return [straights[0], straights.at(-1)].map((piece) => Math.round(piece?.length ?? 0));
};

it.each([1, 2, 4, 20])(
  'OBJ-04 AK13: with a line %d wide should run straight for longer than its tips',
  (strokeWidth) => {
    const tip = lengthOfTip('arrow', strokeWidth);

    const [first = 0, last = 0] = endPieces({ startTip: tip, endTip: tip });

    expect(Math.min(first, last)).toBeGreaterThanOrEqual(tip + 4);
  },
);

it('OBJ-04 AK13: with little room before the tip should make the corner smaller', () => {
  const [, last] = endPieces({ start: { x: 0, y: -20 }, endTip: 12 });

  expect(last).toBe(12);
});

it('OBJ-04 AK13: with less room than the tip needs should turn without a round corner', () => {
  const way = routeConnector(input({ start: { x: 0, y: -8 }, endTip: 12 }));

  expect(way.slice(-2)).toEqual([
    ['L', 300, -8],
    ['L', 300, 0],
  ]);
});

it('OBJ-04 AK13: with a bent line should still run straight before its tip', () => {
  const straight = input({ start: { x: 0, y: 0 }, endSide: 'left', endTip: 12 });

  const [, last] = endPieces({ ...straight, bend: 80 });

  expect(last).toBeGreaterThanOrEqual(16);
});
