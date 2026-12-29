import { expect, it } from 'vitest';
import { baseOf, gridOf, sideAt, slotsFor, type Area, type LayoutPlan } from './slots';

const sides = ['bottom', 'left', 'right', 'top'] as const;
const combinations = sides.flatMap((side) =>
  (['left', 'right'] as const).flatMap((handedness) =>
    [320, 390, 819, 820, 1023, 1024, 1240, 2560].map((width) => ({ side, handedness, width })),
  ),
);

/** Cells an area takes, and the rectangle around them. */
function shapeOf({ rows }: LayoutPlan, area: Area): { cells: number; rectangle: number } {
  const cells = rows.flatMap((row, y) =>
    row.flatMap((name, x) => (name === area ? [{ x, y }] : [])),
  );
  const [xs, ys] = [cells.map(({ x }) => x), cells.map(({ y }) => y)];
  const length = (all: number[]) =>
    all.length === 0 ? 0 : Math.max(...all) - Math.min(...all) + 1;
  return { cells: cells.length, rectangle: length(xs) * length(ys) };
}

it.each(combinations)(
  'PER-02 AK2: with %o should give every part one place of its own',
  (input) => {
    const plan = slotsFor(input);

    for (const area of ['toolbar', 'strip', 'hints', 'zoom', 'panel'] as const) {
      const { cells, rectangle } = shapeOf(plan, area);
      expect(cells, area).toBeGreaterThan(0);
      expect(rectangle, area).toBe(cells);
    }
    expect(new Set(plan.rows.map(({ length }) => length)).size).toBe(1);
  },
);

it.each(sides)(
  'PER-02 AK4: with a narrow window should put the toolbar chosen for %s below',
  (side) => {
    expect(slotsFor({ width: 819, side, handedness: 'right' }).side).toBe('bottom');
    expect(slotsFor({ width: 820, side, handedness: 'right' }).side).toBe(side);
  },
);

it.each([
  ['bottom', 'right', 'right'],
  ['bottom', 'left', 'left'],
  ['right', 'right', 'left'],
  ['left', 'left', 'right'],
  ['top', 'left', 'left'],
] as const)(
  'PER-02 AK2: with the toolbar %s and the %s hand should show the view on the %s',
  (side, handedness, zoom) => {
    expect(slotsFor({ width: 1240, side, handedness }).zoom).toBe(zoom);
  },
);

it('PER-02: with the toolbar on top should put the strip below it', () => {
  const { rows } = slotsFor({ width: 1240, side: 'top', handedness: 'right' });

  expect(rows.findIndex((row) => row.includes('strip'))).toBeGreaterThan(
    rows.findIndex((row) => row.includes('toolbar')),
  );
});

it.each(combinations)('with %o should leave the free height to the row of the board', (input) => {
  const plan = slotsFor(input);

  const grid = gridOf(plan);

  const heights: string[] = grid['gridTemplateRows']?.match(/minmax\(.+, 1fr\)|auto/g) ?? [];
  const free = plan.rows[heights.findIndex((height) => height !== 'auto')] ?? [];
  expect(heights).toHaveLength(plan.rows.length);
  // At the top the view reaches as far down as it needs, beside the board.
  const mayReachDown = ['toolbar', 'panel', ...(plan.isZoomUp ? ['zoom'] : [])];
  expect(free.filter((area) => area !== null && !mayReachDown.includes(area))).toEqual([]);
});

it.each([
  [{ x: 600, y: 790 }, 'bottom'],
  [{ x: 20, y: 400 }, 'left'],
  [{ x: 1190, y: 400 }, 'right'],
  [{ x: 600, y: 96 }, 'top'],
  [{ x: 10, y: 60 }, 'left'],
  [{ x: 600, y: 400 }, null],
] as const)('PER-02 AK1: with the toolbar let go at %o should choose %s', (point, side) => {
  expect(sideAt(point, { width: 1200, height: 800 })).toBe(side);
});

it.each(combinations.filter(({ side }) => side === 'bottom'))(
  'PER-02 AK2: with %o should leave a panel no part in the place of the toolbar',
  (input) => {
    const plan = slotsFor(input);

    const row = plan.rows.find((areas) => areas.includes('toolbar')) ?? [];

    expect(row).not.toContain('panel');
    // Either the toolbar has the row to itself, or the row has columns of its own.
    expect(plan.isBaseApart || row.every((area) => area === 'toolbar')).toBe(true);
  },
);

it('PER-02 AK2: with a wide window should arrange toolbar and view apart from what is above', () => {
  const plan = slotsFor({ width: 1280, side: 'bottom', handedness: 'right' });

  expect(gridOf(plan)['gridTemplateAreas']).toMatch(/"base base base"$/);
  expect(baseOf(plan)['gridTemplateAreas']).toBe('". toolbar zoom"');
});

it('with the toolbar at the side should have no row apart', () => {
  const plan = slotsFor({ width: 1280, side: 'left', handedness: 'right' });

  expect(gridOf(plan)['gridTemplateAreas']).not.toContain('base');
  expect(baseOf(plan)).toEqual({});
});

it.each([
  ['right', ['panel', 'zoom']],
  ['left', ['zoom', 'panel']],
] as const)(
  'PER-02 AK2: with the view at the top and the %s hand should open panels beside it from the upper edge on',
  (handedness, beside) => {
    const { rows } = slotsFor({ width: 967, side: 'bottom', handedness });

    const above = rows.slice(0, -1);

    for (const row of above) {
      expect(row.filter((area) => area === 'panel' || area === 'zoom')).toEqual(beside);
    }
    expect(above).toHaveLength(3);
  },
);

it.each(sides.flatMap((side) => (['left', 'right'] as const).map((hand) => [side, hand] as const)))(
  'PER-02 AK5: with the toolbar %s and the %s hand should open panels on the side of the hand',
  (side, handedness) => {
    expect(slotsFor({ width: 1240, side, handedness }).panel).toBe(handedness);
  },
);
