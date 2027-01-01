import { type FrameEdge, frameEdges, type FrameProps } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { boundsOf } from '../geometry.ts';
import { nothingLaidOut, testObject } from '../test-support.ts';
import type { DrawItem, PathCommand } from './draw-item.ts';
import { type FrameForm, patternOf, roughArea, roughOutline, sidePath } from './frame-edges.ts';
import { frameView } from './frame.ts';

const onAll = (edge: FrameEdge) => ({ top: edge, right: edge, bottom: edge, left: edge });
const formWith = (edge: FrameEdge, changes: Partial<FrameForm> = {}): FrameForm => ({
  ...{ width: 960, height: 540, radius: 12, roundAt: 'all', edges: onAll(edge) },
  ...changes,
});
const edgesOf = (edge: FrameEdge): Partial<FrameProps> => ({
  ...{ edgeTop: edge, edgeRight: edge, edgeBottom: edge, edgeLeft: edge },
});

/** Where the pieces of a path end. */
function endsOf(path: readonly PathCommand[]): { x: number; y: number }[] {
  return path.flatMap((command) =>
    command[0] === 'Z' ? [] : [{ x: Number(command.at(-2)), y: Number(command.at(-1)) }],
  );
}

/** What stands between one beginning and the next. */
function partsOf(path: readonly PathCommand[]): PathCommand[][] {
  const parts: PathCommand[][] = [];
  for (const command of path) {
    if (command[0] === 'M') parts.push([]);
    parts.at(-1)?.push(command);
  }
  return parts;
}

/** Many points on a path, close to each other. */
function finely(path: readonly PathCommand[]): { x: number; y: number }[] {
  const starts = endsOf(path);
  return path.slice(1).flatMap((command, index) => {
    const from = starts[index] ?? { x: 0, y: 0 };
    const numbers = command.slice(1).map(Number);
    const [x1 = 0, y1 = 0, x2 = x1, y2 = y1, x = x1, y = y1] = numbers;
    const isStraight = command[0] === 'L';
    const [first, second] = isStraight
      ? [from, { x, y }]
      : [
          { x: x1, y: y1 },
          { x: x2, y: y2 },
        ];
    return Array.from({ length: 400 }, (_, step) => {
      const share = step / 400;
      const rest = 1 - share;
      const on = (axis: 'x' | 'y', end: number): number =>
        rest ** 3 * from[axis] +
        3 * rest ** 2 * share * first[axis] +
        3 * rest * share ** 2 * second[axis] +
        share ** 3 * end;
      return { x: on('x', x), y: on('y', y) };
    });
  });
}

function itemsOf(props: Partial<FrameProps>): DrawItem[] {
  const frame = testObject('f', 'frame', { width: 960, height: 540, ...props });
  return frameView.draw(frame, {
    ...{ way: [], text: () => null, expanded: false, height: 540 },
    sizeOf: nothingLaidOut,
  });
}

describe.each(['wavy', 'torn', 'zigzag'] as const)('with a %s edge', (edge) => {
  it.each([
    ['usual', {}],
    ['square', { radius: 0 }],
    ['very round', { radius: 72 }],
    ['tiny', { width: 8, height: 8 }],
    ['the smallest', { width: 1, height: 1 }],
    ['long', { width: 100_000, height: 40 }],
  ])('OBJ-05: with a %s frame should follow its sides without standing out', (_case, changes) => {
    const form = formWith(edge, changes);

    const { x, y, width, height } = boundsOf(roughOutline(form)) ?? {
      x: 1,
      y: 1,
      width: 0,
      height: 0,
    };

    // The handles of a curve count as well, so it may be less than the width of the line outside.
    const { depth } = patternOf(form);
    const gaps = [x, y, form.width - x - width, form.height - y - height];
    expect(Math.min(...gaps)).toBeGreaterThan(-1);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(depth);
  });

  it('OBJ-05: with the same size should always draw the same', () => {
    expect(roughOutline(formWith(edge))).toEqual(roughOutline(formWith(edge)));
  });

  it('OBJ-05: with the largest frame should not need more pieces than one of usual size', () => {
    const largest = roughOutline(formWith(edge, { width: 100_000, height: 100_000 }));

    expect(largest.length).toBeLessThan(2_500);
  });
});

describe.each([
  ['usual wavy', 'wavy', { width: 960, height: 540 }],
  ['large wavy', 'wavy', { width: 9_000, height: 6_000 }],
  ['largest wavy', 'wavy', { width: 100_000, height: 100_000 }],
  ['usual torn', 'torn', { width: 960, height: 540 }],
  ['largest torn', 'torn', { width: 100_000, height: 100_000 }],
  ['usual zigzag', 'zigzag', { width: 960, height: 540 }],
  ['largest zigzag', 'zigzag', { width: 100_000, height: 100_000 }],
] as const)('with a %s area', (_case, edge, size) => {
  const form = formWith(edge, size);
  const [core = [], ...parts] = partsOf(roughArea(form));

  it('OBJ-05: should need no more points when seen from near', () => {
    // Only the corners of the inner part may be round.
    expect(core.filter(([kind]) => kind === 'C').length).toBeLessThanOrEqual(4);
    expect(parts.flat().filter(([kind]) => kind === 'C')).toEqual([]);
  });

  it('OBJ-05: should hide its straight pieces below the line', () => {
    const line = finely(sidePath(form, 'top').slice(0, 24));
    const points = endsOf(parts[1]?.slice(0, 6) ?? []);

    // The line is 2 wide, so 1 of it lies on each side.
    const gaps = points.slice(1).map((to, index) => {
      const from = points[index] ?? to;
      const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
      return Math.min(...line.map(({ x, y }) => Math.hypot(x - middle.x, y - middle.y)));
    });
    expect(gaps).toHaveLength(5);
    expect(Math.max(...gaps)).toBeLessThan(1);
  });
});

it.each(['wavy', 'torn', 'zigzag'] as const)(
  'OBJ-05: with an area and a %s edge should cut it into small parts',
  (edge) => {
    const sizes = partsOf(roughArea(formWith(edge))).map(({ length }) => length);

    expect(Math.max(...sizes)).toBeLessThanOrEqual(16);
  },
);

it('OBJ-05: with a filled corner should cover the place where two sides touch', () => {
  const form = formWith('wavy');
  const [corner] = endsOf(sidePath(form, 'right'));
  const area = roughArea(form);

  const goesOn = area.some(
    ([kind, ...numbers], index) =>
      // Not where one part begins or ends, but where its line leads on.
      kind === 'L' &&
      area[index + 1]?.[0] === 'L' &&
      Math.hypot(Number(numbers[0]) - Number(corner?.x), Number(numbers[1]) - Number(corner?.y)) <
        0.001,
  );

  expect(goesOn).toBe(true);
});

it('OBJ-05: with square corners should round rough ones a little, so that no lines cross', () => {
  const [corner] = endsOf(sidePath(formWith('torn', { radius: 0 }), 'right'));

  expect(corner?.x).toBeLessThan(958);
  expect(corner?.y).toBeGreaterThan(2);
});

it('OBJ-05: with one side should reach from the middle of a corner to that of the next', () => {
  const ends = endsOf(sidePath(formWith('smooth', { radius: 0 }), 'right'));

  expect([ends[0], ends.at(-1)]).toEqual([
    { x: 960, y: 0 },
    { x: 960, y: 540 },
  ]);
});

it('OBJ-05: with a frame from before should draw it as ever', () => {
  expect(itemsOf({ fill: 'mint' })).toMatchObject([
    {
      type: 'path',
      fill: 'note-mint',
      stroke: { color: 'frame-line', width: 1, style: 'solid' },
    },
  ]);
});

it('OBJ-05: with a chosen colour should draw the line in it', () => {
  expect(itemsOf({ lineColor: 'blue' })).toMatchObject([{ stroke: { color: 'line-blue' } }]);
});

it.each([
  ['usual', 'note-text-grey'],
  ['blue', 'note-text-blue'],
  ['ink', 'note-ink'],
] as const)(
  'OBJ-05: with %s dashes around a filled frame should draw them on the paper and dark enough for it',
  (lineColor, color) => {
    const [area, line] = itemsOf({ ...edgesOf('dashed'), fill: 'mint', lineColor });

    expect(area).toMatchObject({ fill: 'note-mint', stroke: null });
    expect(line).toMatchObject({ fill: null, stroke: { style: 'dashed', color } });
    expect(line?.type === 'path' && boundsOf(line.path)).toEqual({
      ...{ x: 3, y: 3, width: 954, height: 534 },
    });
  },
);

it('OBJ-05: with dashes around a frame without a fill should draw them as on the board', () => {
  expect(itemsOf(edgesOf('dashed'))).toMatchObject([
    { fill: null, stroke: { style: 'dashed', color: 'frame-line' } },
  ]);
});

it('OBJ-05: with a rough edge and no fill should draw nothing but the line', () => {
  expect(itemsOf({ ...edgesOf('wavy'), fill: 'none' })).toMatchObject([
    { fill: null, stroke: { style: 'solid' } },
  ]);
});

it('OBJ-05: with a rough edge should draw the line on top of the area', () => {
  expect(itemsOf({ ...edgesOf('torn'), fill: 'mint' })).toMatchObject([
    { fill: 'note-mint', stroke: null },
    { fill: null, stroke: { style: 'solid' } },
  ]);
});

it('OBJ-05: with dashes on one side only should draw a line for each side', () => {
  const styles = itemsOf({ edgeBottom: 'dashed' }).flatMap((item) =>
    item.type === 'path' ? (item.stroke?.style ?? []) : [],
  );

  expect(styles).toEqual(['solid', 'solid', 'dashed', 'solid']);
});

describe('with a look for one side', () => {
  const pathsOf = (props: Partial<FrameProps>): readonly PathCommand[][] =>
    itemsOf(props).flatMap((item) => (item.type === 'path' ? [[...item.path]] : []));

  it('OBJ-05: with teeth below should keep the other sides straight and their corners as they are', () => {
    const [area = [], line = []] = pathsOf({ edgeBottom: 'zigzag', fill: 'mint' });
    const ends = endsOf(line);

    expect(area.length).toBeGreaterThan(0);
    expect(ends.filter(({ y }) => y > 100 && y < 520).every(({ x }) => x === 0 || x === 960)).toBe(
      true,
    );
    expect(ends.filter(({ y }) => y > 530 && y < 531.5).length).toBeGreaterThan(20);
    expect(line).toContainEqual(['L', 948, 0]);
  });

  it('OBJ-05: with only the upper corners round should leave the others square', () => {
    const [path = []] = pathsOf({ corners: 'rounder', cornersAt: 'top', fill: 'mint' });

    expect(path.filter(([kind]) => kind === 'C')).toHaveLength(2);
    expect(endsOf(path)).toContainEqual({ x: 960, y: 540 });
    expect(endsOf(path)).toContainEqual({ x: 0, y: 540 });
    expect(boundsOf(path)).toEqual({ x: 0, y: 0, width: 960, height: 540 });
  });

  it('OBJ-05: with a line on the left alone should draw nothing else, and no bent ends', () => {
    const open = { edgeTop: 'none', edgeRight: 'none', edgeBottom: 'none' } as const;
    const lines = pathsOf({ ...open, fill: 'none' });

    expect(lines).toHaveLength(1);
    expect(endsOf(lines[0] ?? []).every(({ x }) => Math.abs(x) < 0.001)).toBe(true);
  });

  it('OBJ-05: without a line on any side should draw the area alone', () => {
    expect(itemsOf({ ...edgesOf('none'), fill: 'mint' })).toMatchObject([
      { fill: 'note-mint', stroke: null },
    ]);
  });

  it('OBJ-05: without an area and without a line should keep the usual one, so that it is found', () => {
    expect(itemsOf({ ...edgesOf('none'), fill: 'none', lineColor: 'blue' })).toMatchObject([
      { fill: null, stroke: { color: 'frame-line', width: 1, style: 'solid' } },
    ]);
  });
});

it.each(
  frameEdges
    .filter((edge) => edge !== 'none')
    .flatMap((edge) => [1, 20, 100, 141, 144, 150, 200, 960].map((width) => ({ edge, width }))),
)(
  'OBJ-05: with a $edge line above alone and very round corners should be seen when $width wide',
  ({ edge, width }) => {
    const open = { edgeRight: 'none', edgeBottom: 'none', edgeLeft: 'none' } as const;
    const look = { corners: 'rounder', fill: 'none', edgeTop: edge, width, height: 300 } as const;
    const lines = itemsOf({ ...open, ...look }).flatMap((item) =>
      item.type === 'path' ? [[...item.path]] : [],
    );

    expect(lines).toHaveLength(edge === 'double' ? 2 : 1);
    expect(boundsOf(lines[0] ?? [])?.width).toBeGreaterThanOrEqual(width / 3 - 0.001);
  },
);
