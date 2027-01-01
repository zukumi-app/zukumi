import type { PathCommand, Point } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { loadLaterParts } from '../later/index.ts';
import { doubleDistance, linesAlong } from './line-styles.ts';
import { pathBeside } from './ornate-lines.ts';
import { ellipsePath, rectanglePath, roundedPath } from './paths.ts';

await loadLaterParts();

const look = { color: 'ink', width: 2 } as const;
const area = { x: 0, y: 0, width: 100, height: 60 };
const level: PathCommand[] = [
  ['M', 0, 0],
  ['L', 100, 0],
];

function placesOf(path: readonly PathCommand[]): Point[] {
  return path.flatMap((command) =>
    command[0] === 'Z' ? [] : [{ x: Number(command.at(-2)), y: Number(command.at(-1)) }],
  );
}

it('OBJ-04 AK5: with any other style should leave the line as it is', () => {
  const stroke = { ...look, style: 'dash_dotted' } as const;

  expect(linesAlong(level, stroke)).toEqual([{ path: level, stroke }]);
});

it('OBJ-04 AK5: with a double open line should lay both beside its middle', () => {
  const lines = linesAlong(level, { ...look, style: 'double' });

  expect(lines.map(({ path }) => placesOf(path).map(({ y }) => y))).toEqual([
    [-2, -2],
    [2, 2],
  ]);
  expect(lines.map(({ stroke }) => stroke.style)).toEqual(['solid', 'solid']);
});

it('OBJ-03 AK1: with a double line around an area should keep the second within it', () => {
  const outline = rectanglePath(area);

  const [outer, inner] = linesAlong(outline, { ...look, style: 'double' });

  expect(outer?.path).toEqual(outline);
  expect(
    new Set(placesOf(inner?.path ?? []).map(({ x, y }) => `${String(x)} ${String(y)}`)),
  ).toEqual(new Set(['4 4', '96 4', '96 56', '4 56']));
});

it.each([1, 2, 4])('OBJ-04 AK5: with a width of %i should leave room to see two lines', (width) => {
  expect(doubleDistance(width) - width).toBeGreaterThanOrEqual(2);
});

describe('OBJ-04 AK5: a line beside another one', () => {
  it('with a round corner should stay at the same distance all the way', () => {
    const beside = placesOf(
      pathBeside(ellipsePath({ x: -50, y: -50, width: 100, height: 100 }), 8),
    );

    const distances = beside.map(({ x, y }) => Math.hypot(x, y));

    expect(Math.min(...distances)).toBeGreaterThan(41.8);
    expect(Math.max(...distances)).toBeLessThan(42.2);
  });

  it('with a corner tighter than the distance should not turn back', () => {
    const beside = placesOf(pathBeside(roundedPath(area, 4), 12));

    expect(beside.every(({ x, y }) => x > 11.9 && x < 88.1 && y > 11.9 && y < 48.1)).toBe(true);
  });

  it('with an area narrower than both distances should draw nothing', () => {
    expect(pathBeside(rectanglePath({ ...area, height: 10 }), 8)).toEqual([]);
  });

  it('with a sharp corner should not point far beyond it', () => {
    const sharp: PathCommand[] = [
      ['M', 0, 0],
      ['L', 100, 0],
      ['L', 0, 5],
    ];

    const furthest = Math.max(...placesOf(pathBeside(sharp, -4)).map(({ x }) => x));

    expect(furthest).toBeLessThanOrEqual(104);
  });
});
