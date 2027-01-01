import type { PathCommand } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { bowedPart, crossingsOver, type RunningLine } from './crossings.ts';
import { courseOf } from './way.ts';

type Place = readonly [number, number];
type Places = readonly [Place, ...Place[]];

function pathThrough([first, ...others]: Places): PathCommand[] {
  return [['M', ...first], ...others.map((place): PathCommand => ['L', ...place])];
}

function line(places: Places, own: Partial<RunningLine> = {}): RunningLine {
  const { straights, length } = courseOf(pathThrough(places));
  return { id: 'x', strokeWidth: 2, straights, between: [0, length], covers: [], ...own };
}

const across: Places = [
  [0, 0],
  [200, 0],
];
const level = line(across);
const upright = (x: number, own: Partial<RunningLine> = {}): RunningLine =>
  line(
    [
      [x, -50],
      [x, 50],
    ],
    own,
  );

function bowOver(places: Places, ...at: number[]): PathCommand[] {
  const course = courseOf(pathThrough(places));
  const crossings = at.map((distance) => ({ line: 'x', at: distance, reach: 7 }));
  return bowedPart(course, [0, course.length], crossings);
}

const kindsOf = (path: readonly PathCommand[]): string => path.map(([kind]) => kind).join('');
/** The highest point of a bow is the end of its first half. */
const topOf = (path: readonly PathCommand[]): unknown =>
  path.find(([kind]) => kind === 'C')?.at(-1);

it('OBJ-04 AK1: with a line across another one should find the place on both', () => {
  expect(crossingsOver(level, upright(80))).toEqual([{ line: 'x', at: 80, reach: 9 }]);
  expect(crossingsOver(upright(80), level)).toEqual([{ line: 'x', at: 50, reach: 9 }]);
});

const text = {
  x: 60,
  y: -10,
  width: 40,
  height: 20,
  rotation: 0,
  turnsAround: 'center',
} as const;
it.each([
  ['at the start of the upper one', upright(5)],
  ['at the end of the upper one', upright(196)],
  [
    'parallel',
    line([
      [0, 4],
      [200, 4],
    ]),
  ],
  ['on the same line', level],
  [
    'almost parallel',
    line([
      [0, -10],
      [200, 10],
    ]),
  ],
  [
    'ending on it',
    line([
      [80, -50],
      [80, 0],
    ]),
  ],
  [
    'turning on it',
    line([
      [80, -50],
      [80, 0],
      [120, 0],
      [120, 50],
    ]),
  ],
  ['with its tip on it', upright(80, { between: [0, 45] })],
  ['with its text on it', upright(80, { covers: [text] })],
])('OBJ-04 AK1: with a lower line %s should stay straight', (_case, lower) => {
  expect(crossingsOver(level, lower)).toEqual([]);
});

it('OBJ-04 AK1: with a wider line below should make a larger bow', () => {
  expect(crossingsOver(level, upright(80, { strokeWidth: 6 }))[0]?.reach).toBe(11);
});

describe('bows', () => {
  it('OBJ-04 AK1: with one crossing should rise above the line and come back to it', () => {
    const path = bowOver(across, 100);

    expect([kindsOf(path), topOf(path)]).toEqual(['MLCCL', -7]);
    expect(path.at(-1)).toEqual(['L', 200, 0]);
  });

  it('OBJ-04 AK1: with the same line in the other direction should rise to the same side', () => {
    expect(
      topOf(
        bowOver(
          [
            [200, 0],
            [0, 0],
          ],
          100,
        ),
      ),
    ).toBe(-7);
  });

  it('OBJ-04 AK1: with crossings close to each other should make one bow over all of them', () => {
    expect(kindsOf(bowOver(across, 100, 112))).toBe('MLCLCL');
  });

  it('OBJ-04 AK1: with crossings apart from each other should make a bow for each', () => {
    expect(kindsOf(bowOver(across, 60, 120))).toBe('MLCCLCCL');
  });

  it('OBJ-04 AK1: with a bow that reaches beyond the drawn part should leave the line straight', () => {
    const course = courseOf(pathThrough(across));

    const path = bowedPart(course, [50, 200], [{ line: 'x', at: 55, reach: 7 }]);

    expect(path).toEqual([
      ['M', 50, 0],
      ['L', 200, 0],
    ]);
  });
});
