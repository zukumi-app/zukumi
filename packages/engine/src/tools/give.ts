import type { Id } from '@zukumi/model';
import { continueWith, finish, type Gesture, type PointerInput, type ToolContext } from './tool.ts';

/**
 * Moves a figure like everything else. Over an object somebody can take care of it gives the object to
 * the person instead, and goes back to where it stood. Whatever it stands on counts only once the
 * pointer has left it, so that the figure can still move there.
 */
export function giving(
  moving: Gesture,
  { figure, pointer, ground }: { figure: Id; pointer: number; ground: Id | null },
): Gesture {
  return {
    ...moving,
    next(input, context) {
      if (input.type === 'abort') return moving.next(input, context);
      if (input.type === 'wait' || input.pointer !== pointer) return continueWith(this);
      const below = belowPointer(input, context);
      const object = below === ground ? null : below;
      if (object === null) return moved(input, context, below);
      if (input.type === 'up')
        return finish({ type: 'put_back' }, { type: 'give', figure, object });
      // Nothing has to line up with what takes the figure.
      return moved({ ...input, exact: true }, context, object);
    },
  };

  function moved(
    input: PointerInput,
    context: ToolContext,
    below: Id | null,
  ): ReturnType<Gesture['next']> {
    const { gesture, effects } = moving.next(input, context);
    if (gesture === null) return finish(...effects);
    const isOnGround = below === ground;
    const next = giving(moving, { figure, pointer, ground: isOnGround ? ground : null });
    return continueWith(next, ...effects, { type: 'aim', object: isOnGround ? null : below });
  }
}

function belowPointer({ alt, at }: PointerInput, context: ToolContext): Id | null {
  return alt ? null : context.takerAt(at);
}
