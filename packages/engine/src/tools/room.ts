import { pan } from './navigate.ts';
import {
  type Begin,
  continueWith,
  finish,
  type Gesture,
  hasMoved,
  type PointerInput,
} from './tool.ts';

/**
 * Pushes everything beyond the pointer aside. The first movement decides about the direction, and a
 * press without any makes room for a note.
 */
export const room: Begin = (press, context) => {
  if (press.device === 'touch' && context.penInUse) return continueWith(pan(press));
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
      const axis = along ? 'x' : 'y';
      const line = current.toBoard(press.at)[axis];
      const { gesture, effects } = widening(press, axis, line).next(input, current);
      return { gesture, effects: [{ type: 'open_room', axis, line }, ...effects] };
    },
  });
};

function widening({ pointer }: PointerInput, axis: 'x' | 'y', line: number): Gesture {
  return {
    name: 'room',
    pansAtEdge: true,
    next(input, context) {
      if (input.type === 'abort') return finish({ type: 'cancel_room' });
      if (input.type === 'wait' || input.pointer !== pointer) return continueWith(this);
      const widen = {
        type: 'widen_room',
        distance: context.toBoard(input.at)[axis] - line,
        isExact: input.exact,
      } as const;
      return input.type === 'up'
        ? finish(widen, { type: 'finish_room' })
        : continueWith(this, widen);
    },
  };
}
