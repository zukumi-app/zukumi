import { pan } from './navigate.ts';
import { type Begin, continueWith, finish, hasMoved, objectTolerance } from './tool.ts';

/** A press names an object, or a place if there is none. Dragging moves the view. */
export const comment: Begin = (press, context) => {
  if (press.device === 'touch' && context.penInUse) return continueWith(pan(press));
  return continueWith({
    name: 'none',
    next(input, current) {
      if (input.type === 'abort') return finish();
      if (input.type === 'wait' || input.pointer !== press.pointer) return continueWith(this);
      if (input.type === 'up') {
        const at = current.toBoard(press.at);
        const object = current.objectAt(at, objectTolerance[press.device] / current.zoom);
        return finish({ type: 'comment', at, object });
      }
      return hasMoved(press, input) ? pan(press).next(input, current) : continueWith(this);
    },
  });
};
