import type { PathCommand, Point, Rect } from '@zukumi/model';
import { expect, it } from 'vitest';
import { centerOf } from '../geometry.ts';
import { range } from '../range.ts';
import { captionMoved } from './caption-moves.ts';
import { captionBox, type CaptionLook } from './captions.ts';
import { type Course, courseOf } from './way.ts';

const line = (...points: readonly (readonly [number, number])[]): PathCommand[] =>
  points.map(([x, y], index) => [index === 0 ? 'M' : 'L', x, y]);
const wide = { size: { width: 200, height: 20 }, direction: 'level' } as const;
const short = { size: { width: 30, height: 20 }, direction: 'level' } as const;
const arch = courseOf([
  ['M', 0, 0],
  ['C', 0, -300, 400, -300, 400, 0],
]);
const narrow = courseOf([
  ['M', 0, 0],
  ['C', 0, -400, 120, -400, 120, 0],
]);
const slanting = (degrees: number) => {
  const angle = (degrees * Math.PI) / 180;
  return courseOf(line([0, 0], [600 * Math.cos(angle), 600 * Math.sin(angle)]));
};
/** From the point on the line to the middle of the text. */
const wayTo = (course: Course, at: number, offset: number, own: CaptionLook): Point => {
  const middle = centerOf(captionBox(course, { at, offset }, own));
  const anchor = course.at(at * course.length);
  return { x: middle.x - anchor.x, y: middle.y - anchor.y };
};
const gapTo = (course: Course, box: Rect): number =>
  Math.min(
    ...range(2_001).map((step) => {
      const { x, y } = course.at((course.length * step) / 2_000);
      const across = Math.max(box.x - x, x - box.x - box.width, 0);
      return Math.hypot(across, Math.max(box.y - y, y - box.y - box.height, 0));
    }),
  );

it.each(
  [wide, short].flatMap((own) =>
    [0, 5, 85, 90, 45, 30].flatMap((degrees) =>
      [6, -6, 24, -24].map((offset) => ({ width: own.size.width, own, degrees, offset })),
    ),
  ),
)(
  'OBJ-04 AK19: with $degrees degrees, a text $width wide and a gap of $offset should keep the gap',
  ({ own, degrees, offset }) => {
    const course = slanting(degrees);

    expect(gapTo(course, captionBox(course, { at: 0.5, offset }, own))).toBeCloseTo(
      Math.abs(offset),
      0,
    );
  },
);

it.each([
  ['wide', wide, 0, 'x'],
  ['wide', wide, 5, 'x'],
  ['wide', wide, 30, 'y'],
  ['wide', wide, 45, 'y'],
  ['wide', wide, 85, 'y'],
  ['wide', wide, 90, 'y'],
  ['short', short, 0, 'x'],
  ['short', short, 5, 'x'],
  ['short', short, 85, 'y'],
  ['short', short, 90, 'y'],
] as const)(
  'OBJ-04 AK19: with a %s text and a line at %3$s degrees should align it with its point',
  (...[, own, degrees, axis]) => {
    for (const offset of [12, -12]) {
      expect(wayTo(slanting(degrees), 0.5, offset, own)[axis]).toBeCloseTo(0);
    }
  },
);

it.each(
  [wide, short].flatMap((own) =>
    [6, 24, -6, -24].flatMap((offset) =>
      // Each half on its own, with the top of the curve in both of them.
      (['first', 'second'] as const).map((half) => ({ width: own.size.width, own, offset, half })),
    ),
  ),
)(
  'OBJ-04 AK19: with a text $width wide and $offset apart led along the $half half of a curve should never jump',
  ({ own, offset, half }) => {
    const steps = 4 * Math.round(arch.length);
    const begin = half === 'first' ? 0 : steps;
    const middles = range(steps + 1).map((step) =>
      centerOf(captionBox(arch, { at: (begin + step) / (2 * steps), offset }, own)),
    );
    const jumps = middles.slice(1).map(({ x, y }, index) => {
      const before = middles[index] ?? { x, y };
      return Math.hypot(x - before.x, y - before.y);
    });

    // It crosses the whole width of a wide text while the line turns only a little.
    expect(Math.max(...jumps)).toBeLessThan(1.5);
  },
);

it.each([
  ['outside', -6],
  ['outside', -24],
  ['inside', 6],
  ['inside', 24],
])(
  'OBJ-04 AK19: with a text %s of a curve and %d apart should keep off the line',
  (...[, offset]) => {
    for (const share of range(9)) {
      const box = captionBox(arch, { at: 0.1 + share / 10, offset }, short);

      expect(gapTo(arch, box)).toBeCloseTo(Math.abs(offset), 0);
    }
  },
);

it('OBJ-04 AK19: with a narrow bow should move a text down to where it has room', () => {
  const box = captionBox(
    narrow,
    { at: 0.5, offset: 6 },
    { ...wide, size: { width: 60, height: 20 } },
  );

  expect(gapTo(narrow, box)).toBeGreaterThan(5);
});

it.each([
  ['wide', wide],
  ['short', short],
])(
  'OBJ-04 AK19: with a %s text dragged around a curve should keep it at the pointer',
  (...[, own]) => {
    let from = { at: 0.1, offset: -12 };
    for (const step of range(80)) {
      const to = centerOf(captionBox(arch, { at: 0.1 + step / 100, offset: -12 }, own));

      from = captionMoved(arch, own, { from, to, snap: 0 });

      const middle = centerOf(captionBox(arch, from, own));
      expect(Math.hypot(middle.x - to.x, middle.y - to.y)).toBeLessThan(1);
    }
  },
);
