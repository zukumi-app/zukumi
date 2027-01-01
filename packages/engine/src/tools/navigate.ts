import type { Point } from '@zukumi/model';
import {
  type Begin,
  continueWith,
  finish,
  type Gesture,
  hasMoved,
  type PointerInput,
} from './tool.ts';

/** The board follows the pointer, and stands still as soon as the pointer lets go. */
export function pan(last: PointerInput): Gesture {
  return {
    name: 'pan',
    next(input) {
      if (input.type === 'abort') return finish();
      if (input.type === 'wait' || input.pointer !== last.pointer) return continueWith(this);
      if (input.type === 'up') return finish();
      const by = { x: input.at.x - last.at.x, y: input.at.y - last.at.y };
      return continueWith(pan(input), { type: 'pan', by });
    },
  };
}

/** A touch beside a pen may be the hand that holds it. It moves the view, but only by a swipe. */
export function rest(press: PointerInput, isAlone: boolean): Gesture {
  return {
    name: 'pan',
    rests: isAlone,
    next(input, context) {
      if (input.type === 'abort') return finish();
      if (input.type === 'wait' || input.pointer !== press.pointer) return continueWith(this);
      if (input.type === 'up') return finish();
      return hasMoved(press, input) ? pan(press).next(input, context) : continueWith(this);
    },
  };
}

/** Two fingers move and zoom at once. When one is lifted, the other goes on moving the view. */
export function pinch(first: PointerInput, second: PointerInput): Gesture {
  return {
    name: 'pan',
    next(input) {
      if (input.type === 'abort') return finish();
      if (input.type === 'wait') return continueWith(this);
      const isFirst = input.pointer === first.pointer;
      if (!isFirst && input.pointer !== second.pointer) return continueWith(this);
      if (input.type === 'up') return continueWith(pan(isFirst ? second : first));

      const [nextFirst, nextSecond] = isFirst ? [input, second] : [first, input];
      const before = middleOf(first.at, second.at);
      const after = middleOf(nextFirst.at, nextSecond.at);
      const factor =
        distanceOf(nextFirst.at, nextSecond.at) / Math.max(1, distanceOf(first.at, second.at));
      return continueWith(
        pinch(nextFirst, nextSecond),
        { type: 'pan', by: { x: after.x - before.x, y: after.y - before.y } },
        { type: 'zoom', factor, anchor: after },
      );
    },
  };
}

function middleOf(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function distanceOf(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** The hand never touches objects. */
export const hand: Begin = (press) => continueWith(pan(press));
