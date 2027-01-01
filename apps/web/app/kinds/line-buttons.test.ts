import type { Point } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { placeLineButtons } from './line-buttons';

const isFree = (): boolean => true;
const bounds = { x: 200, y: 120, width: 300, height: 150 };
const canvas = { width: 800, height: 600 };
const grid = {
  direction: 'ltr' as const,
  width: 600,
  height: 300,
  rows: [
    { id: 'a', start: 0, size: 100 },
    { id: 'b', start: 100, size: 140 },
    { id: 'c', start: 240, size: 60 },
  ],
  columns: [
    { id: 'd', start: 0, size: 180 },
    { id: 'e', start: 180, size: 420 },
  ],
};

it.each([24, 44])(
  'OBJ-08 AK4: with %i px targets should centre both beyond the connection points',
  (size) => {
    const buttons = placeLineButtons(bounds, grid, { size, canvas, obstacles: [], isFree }, null);

    expect(buttons).toHaveLength(2);
    const [row, column] = buttons;
    expect(row).toMatchObject({ line: 'rows', after: 'c', x: 350 - size / 2 });
    expect(row?.y).toBeGreaterThanOrEqual(270 + 20 + size / 2);
    expect(column).toMatchObject({ line: 'columns', after: 'e', y: 195 - size / 2 });
    expect(column?.x).toBeGreaterThanOrEqual(500 + 20 + size / 2);
  },
);

it.each([
  ['rows', { x: 203, y: 237 }, 'b', 200, 240],
  ['columns', { x: 295, y: 118 }, 'd', 290, 120],
] as const)(
  'OBJ-08 AK4: with the pointer between %s should follow the measured divider at half zoom',
  (...[line, point, after, x, y]) => {
    const buttons = placeLineButtons(
      bounds,
      grid,
      { size: 24, canvas, obstacles: [], isFree },
      point,
    );

    expect(buttons[2]).toMatchObject({ line, after, x: x - 12, y: y - 12 });
  },
);

describe('columns that run from the right', () => {
  const [first, second] = grid.columns;
  const turned = {
    ...grid,
    direction: 'rtl' as const,
    columns: [
      { ...first, id: 'd', start: 420, size: 180 },
      { ...second, id: 'e', start: 0, size: 420 },
    ],
  };
  const room = { size: 24, canvas, obstacles: [], isFree };

  it('OBJ-08 AK4: with the last one should add behind it on the left', () => {
    const [row, column] = placeLineButtons(bounds, turned, room, null);

    expect(row).toMatchObject({ line: 'rows', after: 'c', y: 306 });
    expect(column).toMatchObject({ line: 'columns', after: 'e', x: 200 - 36 - 24, y: 183 });
  });

  it('OBJ-08 AK4: with the pointer between two should insert behind the right one', () => {
    const buttons = placeLineButtons(bounds, turned, room, { x: 412, y: 118 });

    expect(buttons[2]).toMatchObject({ line: 'columns', after: 'd', x: 410 - 12 });
  });
});

it('OBJ-08 AK4: with a finger near the middle should leave the left connection point free', () => {
  const buttons = placeLineButtons(
    bounds,
    grid,
    { size: 44, canvas, obstacles: [], isFree },
    { x: 203, y: 170 },
  );

  expect(buttons[2]?.x).toBeGreaterThanOrEqual(180 + 22);
});

it.each([
  { x: 290, y: 170 },
  { x: 200, y: 120 },
  { x: 200, y: 270 },
])(
  'OBJ-08 AK4: with the pointer at %o away from inner edge divisions should offer only the ends',
  (point) => {
    expect(
      placeLineButtons(bounds, grid, { size: 24, canvas, obstacles: [], isFree }, point),
    ).toHaveLength(2);
  },
);

it('OBJ-08 AK4: with a toolbar right below should move closer, beside the connection point', () => {
  const toolbar = { x: 100, y: 314, width: 600, height: 60 };

  const [row] = placeLineButtons(
    bounds,
    grid,
    { size: 24, canvas, obstacles: [toolbar], isFree },
    null,
  );

  expect(row).toMatchObject({ line: 'rows', y: 278 });
  expect(row?.x).toBeGreaterThanOrEqual(350 + 20);
});

it('OBJ-08 AK4: with a bar below and no room on the right should omit covered buttons', () => {
  const bar = { x: 150, y: 280, width: 400, height: 48 };

  expect(
    placeLineButtons(
      bounds,
      grid,
      { size: 24, canvas: { ...canvas, width: 525 }, obstacles: [bar], isFree },
      null,
    ),
  ).toEqual([]);
});

it('OBJ-08 AK4: with a tiny table should hide every button', () => {
  const tiny = { ...bounds, height: 20 };

  expect(
    placeLineButtons(tiny, grid, { size: 24, canvas, obstacles: [], isFree }, { x: 200, y: 126 }),
  ).toEqual([]);
});

it('OBJ-13 AK4: with rows alone should offer nothing for columns', () => {
  const lanes = { ...grid, columns: [] };

  const buttons = placeLineButtons(
    bounds,
    lanes,
    { size: 24, canvas, obstacles: [], isFree },
    { x: 290, y: 118 },
  );

  expect(buttons).toMatchObject([{ line: 'rows', after: 'c', append: true }]);
});

it('OBJ-08 AK4: with another object right below should move closer, beside the connection point', () => {
  const isNoteThere = ({ x, y }: Point): boolean => x < 370 && y > 280;
  const room = { size: 24, canvas, obstacles: [], isFree: (at: Point) => !isNoteThere(at) };

  const [row] = placeLineButtons(bounds, grid, room, null);

  expect(row).toMatchObject({ line: 'rows', x: 382, y: 278 });
});

it('OBJ-08 AK4: with another object along the middle of a side should move to the closest place beside it', () => {
  const isNoteThere = ({ x, y }: Point): boolean => x > 260 && x < 440 && y > 270;
  const room = { size: 24, canvas, obstacles: [], isFree: (at: Point) => !isNoteThere(at) };

  const [row] = placeLineButtons(bounds, grid, room, null);

  expect(row).toMatchObject({ line: 'rows', x: 430, y: 278 });
});

it('OBJ-08 AK4: with other objects all along a side should leave the button out', () => {
  const room = { size: 24, canvas, obstacles: [], isFree: ({ x }: Point) => x < 500 };

  const buttons = placeLineButtons(bounds, grid, room, null);

  expect(buttons.map(({ line }) => line)).toEqual(['rows']);
});
