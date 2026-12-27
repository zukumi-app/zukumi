import { pan } from './navigate.ts';
import {
  type Begin,
  continueWith,
  type Effect,
  finish,
  type Gesture,
  type PointerInput,
  type ToolContext,
} from './tool.ts';

/** Shows others a place for a moment. Nothing on the board changes. */
export const laser: Begin = (press, context) => {
  if (press.device === 'touch' && context.penInUse) return continueWith(pan(press));
  return continueWith(pointing(press.pointer), pointed(press, context));
};

function pointing(pointer: number): Gesture {
  return {
    name: 'laser',
    next(input, context) {
      if (input.type === 'abort') return finish();
      if (input.type === 'wait' || input.pointer !== pointer) return continueWith(this);
      const effect = pointed(input, context);
      return input.type === 'up' ? finish(effect) : continueWith(this, effect);
    },
  };
}

function pointed({ trail }: PointerInput, context: ToolContext): Effect {
  return { type: 'point', places: trail.map(({ at }) => context.toBoard(at)) };
}
