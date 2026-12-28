import type { Point } from '@zukumi/model';
import { pan } from './navigate.ts';
import { type Begin, continueWith, type Effect, finish, type ToolContext } from './tool.ts';

/** CSS pixels, so that the eraser is as large at every zoom. */
const RADIUS = 10;

/** Wipes over lines. What it leaves of them is saved when the person lets go. */
export const erase: Begin = (press, context) => {
  if (press.device === 'touch' && context.penInUse) return continueWith(pan(press));
  let last = context.toBoard(press.at);
  const step = (to: Point, { zoom }: ToolContext): Effect => {
    const effect = { type: 'erase', from: last, to, radius: RADIUS / zoom } as const;
    last = to;
    return effect;
  };
  return continueWith(
    {
      name: 'draw',
      next(input, current) {
        if (input.type === 'abort') return finish({ type: 'cancel_erase' });
        if (input.type === 'wait' || input.pointer !== press.pointer) return continueWith(this);
        const effect = step(current.toBoard(input.at), current);
        return input.type === 'up'
          ? finish(effect, { type: 'finish_erase' })
          : continueWith(this, effect);
      },
    },
    step(last, context),
  );
};
