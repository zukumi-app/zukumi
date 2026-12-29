import { expect, it } from 'vitest';
import type { Point } from '@zukumi/model';
import { createPalette } from '../render/palette.ts';
import { createTestSign } from './test-support.ts';
import { Trails } from './trails.ts';

const onScreen = (point: Point): Point => point;

interface Line {
  readonly width: number;
  readonly opacity: number;
  /** From the first to the last place, null where nothing is left. */
  readonly reach: readonly [Point, Point] | null;
}

const numberIn = (style: string, name: string): number =>
  Number(new RegExp(`${name}:([\\d.]+)`).exec(style)?.[1]);

function reachOf(way: string): Line['reach'] {
  const numbers = [...way.matchAll(/-?[\d.]+/g)].map(([number]) => Number(number));
  const [left, top, right, bottom] = [...numbers.slice(0, 2), ...numbers.slice(-2)];
  if (left === undefined || top === undefined || right === undefined) return null;
  return [
    { x: left, y: top },
    { x: right, y: bottom ?? Number.NaN },
  ];
}

function setUp() {
  const { sign, seen } = createTestSign();
  const trails = new Trails(sign, createPalette('light'));
  const paths = () => seen.children[0]?.children ?? [];
  const lineOf = ({ attributes, style: { cssText } }: ReturnType<typeof paths>[number]): Line => ({
    width: numberIn(cssText, 'stroke-width'),
    opacity: numberIn(cssText, 'opacity'),
    reach: reachOf(attributes.get('d') ?? ''),
  });
  return {
    trails,
    /** How far the line of every trail reaches, without the part that fades. */
    linesAt: (now: number, toScreen = onScreen) => {
      trails.show(now, toScreen);
      return paths()
        .filter(({ attributes }) => attributes.has('data-trail'))
        .map((path) => lineOf(path).reach);
    },
    /** Everything drawn, from the bottom to the top. */
    layersAt: (now: number) => {
      trails.show(now, onScreen);
      return paths().map(lineOf);
    },
  };
}

/** Draws to the right at 1 px each millisecond, starting at 0. */
function drawFor(trails: Trails, duration: number, by: string | null = 'c1'): void {
  for (let now = 0; now <= duration; now += 10) trails.draw(by, 'ocean', { x: now, y: 0 }, now);
}

const from = (x: number, to: number) => [
  { x, y: 0 },
  { x: to, y: 0 },
];

it('ZUS-12 AK2: with a trail finished should run out from its beginning to its end', () => {
  const { trails, linesAt } = setUp();
  drawFor(trails, 1_000);
  trails.end('c1', 1_000);

  const shown = [1_000, 1_500, 2_000, 2_499, 2_500].map((now) => linesAt(now));

  // Its end that fades goes ahead, so the line itself is gone a little earlier.
  expect(shown).toEqual([[from(0, 1_000)], [from(500, 1_000)], [from(1_000, 1_000)], [null], []]);
});

it('ZUS-12 AK2: with a short stroke should stand first and then run out as quickly as it came', () => {
  const { trails, linesAt } = setUp();
  drawFor(trails, 200);
  trails.end('c1', 200);

  const shown = [999, 1_100].map((now) => linesAt(now));

  expect(shown).toEqual([[from(0, 200)], [from(100, 200)]]);
  expect(trails.nextChange(200)).toBe(1_000);
  expect(trails.nextChange(1_000)).toBe(1_700);
});

it('ZUS-12 AK2: with a trail running out should ask for pictures only as long as it does', () => {
  const { trails } = setUp();
  drawFor(trails, 200);
  const isRunningAt = (now: number): boolean => trails.show(now, onScreen);
  const drawing = isRunningAt(200);
  trails.end('c1', 200);

  const finished = [999, 1_001, 1_699, 1_700].map(isRunningAt);

  expect([drawing, ...finished]).toEqual([false, false, true, true, false]);
});

it('ZUS-12 AK2: with a trail running out should get thinner and fainter towards its end', () => {
  const { trails, layersAt } = setUp();
  drawFor(trails, 1_000);
  trails.end('c1', 1_000);

  const layers = layersAt(1_500);

  const line = layers.slice(layers.length / 2);
  const starts = line.map(({ reach }) => reach?.[0].x ?? Number.NaN);
  const widths = line.map(({ width }) => width);
  expect(starts).toEqual(starts.toSorted((a, b) => a - b));
  expect(widths).toEqual(widths.toSorted((a, b) => a - b));
  expect([starts[0], starts.at(-1)]).toEqual([62.5, 500]);
  expect([line[0]?.opacity, line.at(-1)?.opacity]).toEqual([0.125, 1]);
});

it('BAR-07 AK2: with reduced motion should leave a finished trail and take it away as a whole', () => {
  const { trails, linesAt } = setUp();
  trails.reducedMotion = true;
  drawFor(trails, 1_000);
  trails.end('c1', 1_000);

  const shown = [1_000, 2_499, 2_500].map((now) => linesAt(now));

  expect(shown).toEqual([[from(0, 1_000)], [from(0, 1_000)], []]);
  expect(trails.show(2_000, onScreen)).toBe(false);
});

it('ZUS-12 AK2: with the pointer held still should keep the trail without a change', () => {
  const { trails, linesAt } = setUp();
  drawFor(trails, 1_000);
  const before = linesAt(1_000);

  trails.draw('c1', 'ocean', { x: 1_000, y: 0 }, 9_000);

  expect(linesAt(9_000)).toEqual(before);
  expect(trails.nextChange(9_000)).toBeNull();
});

it('ZUS-12 AK2: with somebody going on after a rest should keep what was drawn before it', () => {
  const { trails, linesAt } = setUp();
  drawFor(trails, 1_000);

  trails.draw('c1', 'ocean', { x: 1_010, y: 0 }, 9_000);

  expect(linesAt(9_000)).toEqual([from(0, 1_010)]);
});

it('ZUS-12 AK2: with somebody drawing on and on should take along what is older than three seconds', () => {
  const { trails, layersAt } = setUp();

  drawFor(trails, 5_000);

  const layers = layersAt(5_000);
  expect(layers.at(-1)?.reach).toEqual(from(2_500, 5_000));
  expect(layers[layers.length / 2]?.reach).toEqual(from(2_062.5, 2_500));
});

it('ZUS-12 AK1: with places reported together should run out evenly over them', () => {
  const { trails, linesAt } = setUp();
  trails.draw(null, 'ocean', { x: 0, y: 0 }, 0);
  const places = [25, 50, 75, 100].map((x) => ({ x, y: 0 }));
  trails.drawAll(null, 'ocean', places, 100);
  trails.end(null, 100);

  expect(linesAt(1_050)).toEqual([from(50, 100)]);
});

it('ZUS-12 AK1: with a corner should round it and still begin and end where the person did', () => {
  const { trails, linesAt } = setUp();
  trails.draw('c1', 'ocean', { x: 0, y: 0 }, 0);
  trails.draw('c1', 'ocean', { x: 50, y: 0 }, 50);

  trails.draw('c1', 'ocean', { x: 50, y: 50 }, 100);

  expect(linesAt(100)).toEqual([
    [
      { x: 0, y: 0 },
      { x: 50, y: 50 },
    ],
  ]);
});

it('ZUS-12 AK1: with a second stroke should show both, not joined', () => {
  const { trails, linesAt } = setUp();
  trails.draw('c1', 'ocean', { x: 0, y: 0 }, 0);
  trails.end('c1', 0);

  trails.draw('c1', 'ocean', { x: 90, y: 0 }, 500);

  expect(linesAt(500)).toEqual([from(0, 0), from(90, 90)]);
});

it('ZUS-12 AK1: with the view moved should stay at its place on the board', () => {
  const { trails, linesAt } = setUp();
  trails.draw(null, 'ocean', { x: 10, y: 0 }, 0);

  const moved = linesAt(1, ({ x, y }) => ({ x: x * 2 + 5, y: y * 2 }));

  expect(moved).toEqual([from(25, 25)]);
});

it.each([
  ['others', 0],
  ['own', 9],
] as const)(
  'ZUS-12 AK3: with the trails of "%s" taken away should leave the rest',
  (whose, left) => {
    const { trails, linesAt } = setUp();
    trails.draw(null, 'ocean', { x: 0, y: 0 }, 0);
    trails.draw('c1', 'violet', { x: 9, y: 0 }, 0);

    trails.clear(whose);

    expect(linesAt(1)).toEqual([from(left, left)]);
  },
);
