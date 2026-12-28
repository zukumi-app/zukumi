import { expect, it } from 'vitest';
import type { Point } from '@zukumi/model';
import { createPalette } from '../render/palette.ts';
import { createTestSign } from './test-support.ts';
import { Trails } from './trails.ts';

const onScreen = (point: Point): Point => point;

function setUp() {
  const { sign, seen } = createTestSign();
  const trails = new Trails(sign, createPalette('light'));
  /** The way of every line. Each trail has two, a rim and the line on it. */
  const linesAt = (now: number, toScreen = onScreen) => {
    trails.show(now, toScreen);
    const paths = seen.children[0]?.children ?? [];
    return paths
      .filter((...[, index]) => index % 2 === 1)
      .map(({ attributes }) => attributes.get('d'));
  };
  return { trails, linesAt };
}

it('ZUS-12 AK2: with a trail finished should leave it as it is and then take it away as a whole', () => {
  const { trails, linesAt } = setUp();
  trails.draw('c1', 'ocean', { x: 0, y: 0 }, 0);
  trails.draw('c1', 'ocean', { x: 50, y: 0 }, 1_000);
  trails.end('c1', 1_000);

  const [first, last, after] = [1_001, 2_499, 2_500].map((now) => linesAt(now));

  expect(first).toEqual(['M0.0 0.0L0.0 0.0L50.0 0.0']);
  expect(last).toEqual(first);
  expect(after).toEqual([]);
});

it('ZUS-12 AK2: with the pointer held still should keep the trail without a change', () => {
  const { trails, linesAt } = setUp();
  trails.draw('c1', 'ocean', { x: 0, y: 0 }, 0);
  trails.draw('c1', 'ocean', { x: 50, y: 0 }, 100);
  const before = linesAt(200);

  trails.draw('c1', 'ocean', { x: 50, y: 0 }, 9_000);

  expect(linesAt(9_000)).toEqual(before);
  expect(trails.nextChange).toBeNull();
});

it('ZUS-12 AK2: with somebody drawing on and on should take along what is older than three seconds', () => {
  const { trails, linesAt } = setUp();
  trails.draw('c1', 'ocean', { x: 0, y: 0 }, 0);
  trails.draw('c1', 'ocean', { x: 10, y: 0 }, 1_000);

  trails.draw('c1', 'ocean', { x: 20, y: 0 }, 3_500);

  expect(linesAt(3_500)).toEqual(['M10.0 0.0L10.0 0.0L20.0 0.0']);
});

it('ZUS-12 AK1: with a second stroke should show both, not joined', () => {
  const { trails, linesAt } = setUp();
  trails.draw('c1', 'ocean', { x: 0, y: 0 }, 0);
  trails.end('c1', 0);

  trails.draw('c1', 'ocean', { x: 90, y: 0 }, 500);

  expect(linesAt(500)).toEqual(['M0.0 0.0L0.0 0.0', 'M90.0 0.0L90.0 0.0']);
  expect(trails.nextChange).toBe(1_500);
});

it('ZUS-12 AK1: with the view moved should stay at its place on the board', () => {
  const { trails, linesAt } = setUp();
  trails.draw(null, 'ocean', { x: 10, y: 10 }, 0);

  const moved = linesAt(1, ({ x, y }) => ({ x: x * 2 + 5, y: y * 2 }));

  expect(moved).toEqual(['M25.0 20.0L25.0 20.0']);
});

it.each([
  ['others', ['M0.0 0.0L0.0 0.0']],
  ['own', ['M9.0 9.0L9.0 9.0']],
] as const)(
  'ZUS-12 AK3: with the trails of "%s" taken away should leave the rest',
  (whose, left) => {
    const { trails, linesAt } = setUp();
    trails.draw(null, 'ocean', { x: 0, y: 0 }, 0);
    trails.draw('c1', 'violet', { x: 9, y: 9 }, 0);

    trails.clear(whose);

    expect(linesAt(1)).toEqual(left);
  },
);
