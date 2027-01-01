import type { Point } from '@zukumi/model';
import {
  type Begin,
  continueWith,
  finish,
  type Gesture,
  hasMoved,
  type PointerInput,
  type Step,
  type ToolContext,
} from './tool.ts';

/**
 * Pushes everything beyond the pointer aside. The first movement decides about the direction, Shift
 * takes the other one, and a press without any movement makes room for a note.
 */
export const room: Begin = (press) => {
  return continueWith({
    name: 'none',
    next(input, current) {
      if (input.type === 'abort') return finish();
      if (input.type === 'wait' || input.pointer !== press.pointer) return continueWith(this);
      if (input.type === 'up') {
        return finish({ type: 'room_for_note', at: current.toBoard(press.at) });
      }
      if (!hasMoved(press, input)) return continueWith(this);
      const along = Math.abs(input.at.x - press.at.x) >= Math.abs(input.at.y - press.at.y);
      // Only a change of the key counts. Whoever has held it before may have meant something else.
      const usual = { from: current.toBoard(press.at), along, shift: input.shift };
      return opening(press, usual, input, current);
    },
  });
};

type Axis = 'x' | 'y';

/** Where a person began, which way they went first, and whether Shift was held then. */
interface Beginning {
  readonly from: Point;
  readonly along: boolean;
  readonly shift: boolean;
}

function axisFor({ along, shift }: Beginning, input: PointerInput): Axis {
  return along === (input.shift === shift) ? 'x' : 'y';
}

/** Opening room also closes what has been open in the other direction. */
function opening(
  press: PointerInput,
  beginning: Beginning,
  input: PointerInput,
  context: ToolContext,
): Step {
  const axis = axisFor(beginning, input);
  const line = beginning.from[axis];
  const { gesture, effects } = widening(press, beginning, axis).next(input, context);
  return { gesture, effects: [{ type: 'open_room', axis, line }, ...effects] };
}

function widening(press: PointerInput, beginning: Beginning, axis: Axis): Gesture {
  return {
    name: 'room',
    pansAtEdge: true,
    next(input, context) {
      if (input.type === 'abort') return finish({ type: 'cancel_room' });
      if (input.type === 'wait' || input.pointer !== press.pointer) return continueWith(this);
      if (axisFor(beginning, input) !== axis) return opening(press, beginning, input, context);
      const widen = {
        type: 'widen_room',
        distance: context.toBoard(input.at)[axis] - beginning.from[axis],
        isExact: input.exact,
      } as const;
      return input.type === 'up'
        ? finish(widen, { type: 'finish_room' })
        : continueWith(this, widen);
    },
  };
}
