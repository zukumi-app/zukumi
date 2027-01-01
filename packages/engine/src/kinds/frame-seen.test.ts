import {
  type FrameEdge,
  frameCorners,
  frameEdges,
  type FrameProps,
  frameSides,
  type Point,
} from '@zukumi/model';
import { expect, it } from 'vitest';
import { boundsOf } from '../geometry.ts';
import { nothingLaidOut, testObject } from '../test-support.ts';
import type { PathCommand } from './draw-item.ts';
import { frameView } from './frame.ts';

const context = {
  way: [],
  text: () => null,
  expanded: false,
  width: 0,
  height: 0,
  sizeOf: nothingLaidOut,
};
const lines = frameEdges.filter((edge) => edge !== 'none');
const sizes = [1, 8, 60, 100, 141, 144, 200].flatMap((narrow) => [
  { width: 400, height: narrow },
  { width: narrow, height: 300 },
  { width: 300, height: narrow },
  { width: narrow, height: narrow },
]);

/** Every choice of sides that have this line, from none of them to all four. */
function sidesWith(edge: FrameEdge) {
  const either = [edge, 'none'] as const;
  return either.flatMap((edgeTop) =>
    either.flatMap((edgeRight) =>
      either.flatMap((edgeBottom) =>
        either.map((edgeLeft) => ({ edgeTop, edgeRight, edgeBottom, edgeLeft })),
      ),
    ),
  );
}

const roundings = frameCorners.flatMap((corners) =>
  (['all', ...frameSides] as const).map((cornersAt) => ({ corners, cornersAt })),
);

function linesOf(props: Partial<FrameProps>): (readonly PathCommand[])[] {
  return frameView
    .draw(testObject('f', 'frame', props), context)
    .flatMap((item) => (item.type === 'path' && item.stroke !== null ? [item.path] : []));
}

/** Where the pieces of a line end. */
function endsOf(path: readonly PathCommand[]): Point[] {
  return path.flatMap((command) => {
    const [x, y] = command.slice(-2);
    return typeof x === 'number' && typeof y === 'number' ? [{ x, y }] : [];
  });
}

const looksWith = (edge: FrameEdge): Partial<FrameProps>[] =>
  sizes.flatMap((size) =>
    sidesWith(edge).flatMap((sides) =>
      roundings.map((rounding) => ({ ...size, ...sides, ...rounding, fill: 'none' as const })),
    ),
  );

const lengthOf = (path: readonly PathCommand[]): number => {
  const { width, height } = boundsOf(path) ?? { width: 0, height: 0 };
  return Math.max(width, height);
};

it.each(lines)(
  'OBJ-05: with %s lines at any sides and any corners should show each of them on narrow frames',
  (edge) => {
    const unseen = looksWith(edge).filter((look) => {
      const drawn = linesOf(look);
      const least = Math.min(look.width ?? 0, look.height ?? 0) / 3 - 0.001;
      return drawn.length === 0 || drawn.some((path) => lengthOf(path) < least);
    });

    expect(unseen).toEqual([]);
  },
);

it.each(lines)(
  'ZFL-04 AK4: with %s lines at any sides and any corners should catch narrow frames all along',
  (edge) => {
    const missed = looksWith(edge).filter((look) => {
      const frame = testObject('f', 'frame', look);
      const isCaught = (point: Point): boolean =>
        frameView.hit(frame, point, 6, context)?.type === 'edge';
      return !linesOf(look).flatMap(endsOf).every(isCaught);
    });

    expect(missed).toEqual([]);
  },
);
