import type { Id, Point, Side } from '@zukumi/model';
import {
  type ConnectorGrip,
  type ConnectorStart,
  continueWith,
  type Effect,
  finish,
  type Gesture,
  hasMoved,
  nextOnLine,
  type PointerInput,
  type ToolContext,
} from './tool.ts';

/** Dragging from a connection point draws a connector. A click there adds a following object. */
export function connect(press: PointerInput, from: { object: Id; side: Side }): Gesture {
  return {
    name: 'none',
    next(input, context) {
      if (input.type === 'abort') return finish();
      if (input.type === 'wait' || input.pointer !== press.pointer) return continueWith(this);
      if (input.type === 'up') return finish({ type: 'follow', ...from });
      if (!hasMoved(press, input)) return continueWith(this);
      return connecting(from).next(input, context);
    },
  };
}

/**
 * Leads a connector to wherever a pointer is let go next. The pointer may be pressed all the time,
 * or only click on where the connector begins and where it ends.
 */
export function connecting(from: ConnectorStart): Gesture {
  return {
    name: 'connect',
    pansAtEdge: true,
    next(input, context) {
      if (input.type === 'abort') return finish({ type: 'cancel_connect' });
      if (input.type === 'wait' || input.type === 'down') return continueWith(this);
      const to = context.toBoard(input.at);
      const show = { type: 'connect', from, to, ...held(input) } as const;
      return input.type === 'up'
        ? finish(show, { type: 'finish_connect', at: input.at })
        : continueWith(this, show);
    },
  };
}

/**
 * Takes one end of a connector to another place, or bends its middle. A click chooses an end for the
 * keyboard, and one on the middle a connector that lies below. A double click leaves the place of an
 * end or the way of the middle to the connector.
 */
export function reconnect(
  press: PointerInput,
  { object, grip }: { readonly object: Id; readonly grip: ConnectorGrip },
  context: ToolContext,
): Gesture {
  const from = context.toBoard(press.at);
  const showAt = (to: Point, keys: HeldKeys): Effect =>
    grip === 'middle'
      ? { type: 'bend', object, from, to }
      : { type: 'reconnect', object, end: grip, to, ...keys };
  return {
    name: 'none',
    next(input, current) {
      if (input.type === 'abort') return finish();
      if (input.type === 'wait' || input.pointer !== press.pointer) return continueWith(this);
      if (input.type === 'up') {
        const isDouble = press.clicks === 2;
        if (grip === 'middle') {
          if (isDouble) return finish({ type: 'unbend', object });
          const next = nextOnLine(object, current);
          return next === null ? finish() : finish({ type: 'select', objects: [next] });
        }
        return finish({ type: isDouble ? 'loosen' : 'choose_end', object, end: grip });
      }
      if (!hasMoved(press, input)) return continueWith(this);
      return leading(press.pointer, showAt).next(input, current);
    },
  };
}

interface HeldKeys {
  readonly isExact: boolean;
  readonly isInSteps: boolean;
}

function held({ exact, shift }: PointerInput): HeldKeys {
  return { isExact: exact, isInSteps: shift };
}

function leading(pointer: number, showAt: (to: Point, keys: HeldKeys) => Effect): Gesture {
  return {
    name: 'connect',
    pansAtEdge: true,
    next(input, context) {
      if (input.type === 'abort') return finish({ type: 'cancel_reshape' });
      if (input.type === 'wait' || input.pointer !== pointer) return continueWith(this);
      const show = showAt(context.toBoard(input.at), held(input));
      return input.type === 'up'
        ? finish(show, { type: 'finish_reshape' })
        : continueWith(this, show);
    },
  };
}
