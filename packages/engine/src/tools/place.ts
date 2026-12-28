import type { Point, Rect } from '@zukumi/model';
import { rectBetween, type Size } from '../geometry.ts';
import type { ObjectTemplate } from '../contract.ts';
import { connecting } from './connect.ts';
import type { Guide } from '../snapping/snap.ts';
import { pan } from './navigate.ts';
import {
  type Begin,
  type ConnectorStart,
  continueWith,
  finish,
  type Gesture,
  handleTolerance,
  hasMoved,
  isLongPress,
  placeNear,
  type PointerInput,
  type ToolContext,
} from './tool.ts';

/** A press puts the object down. Dragging gives it a size first, or takes it along. */
export function place(template: ObjectTemplate): Begin {
  return (press, context) => {
    if (press.device === 'touch' && context.penInUse) return continueWith(pan(press));
    // The points beside objects are only there until the pointer moves on.
    const from = startOf(press, context);
    return continueWith({
      name: 'none',
      waits: press.device !== 'mouse',
      next(input, current) {
        if (input.type === 'abort') return finish();
        if (input.type === 'wait') {
          return isLongPress(press, input)
            ? finish({ type: 'menu', at: press.at })
            : continueWith(this);
        }
        if (input.pointer !== press.pointer) return continueWith(this);
        if (input.type === 'up') {
          // A connector has a second end, which the next click chooses.
          if (template.kind === 'connector') return continueWith(connecting(from));
          const { at } = placeNear(template, current.toBoard(press.at), input, current);
          return finish({ type: 'place', template, at });
        }
        if (!hasMoved(press, input)) return continueWith(this);
        const dragged =
          template.kind === 'connector' ? connecting(from) : dragFrom(press, template, context);
        return dragged.next(input, current);
      },
    });
  };
}

function dragFrom(press: PointerInput, template: ObjectTemplate, context: ToolContext): Gesture {
  const start = context.toBoard(press.at);
  if (template.kind === 'text') return spanText(press, start, template);
  if (template.kind === 'shape' || template.kind === 'frame') {
    return draw(press, press.exact ? start : context.snapping.corner(start), template);
  }
  return carryNew(template, press.pointer);
}

/** At the connection point below the pointer, else wherever the press was. */
function startOf(press: PointerInput, context: ToolContext): ConnectorStart {
  return (
    context.connectionPointAt(press.at, handleTolerance[press.device]) ?? {
      point: context.toBoard(press.at),
    }
  );
}

/** The new object follows the pointer. Letting go over something else, or leaving, puts it away. */
export function carryNew(template: ObjectTemplate, pointer: number): Gesture {
  if (template.kind === 'connector') return carryLine(pointer);
  return {
    name: 'place',
    pansAtEdge: true,
    next(input, context) {
      if (input.type === 'abort') return finish({ type: 'withdraw' });
      if (input.type === 'wait' || input.pointer !== pointer) return continueWith(this);
      const { at, guides } = placeNear(template, context.toBoard(input.at), input, context);
      if (input.type !== 'up') return continueWith(this, { type: 'offer', template, at, guides });
      return context.isCovered(input.at)
        ? finish({ type: 'withdraw' })
        : finish({ type: 'place', template, at });
    },
  };
}

/** A connector begins where the pointer is let go. The next click chooses its other end. */
function carryLine(pointer: number): Gesture {
  return {
    name: 'place',
    pansAtEdge: true,
    next(input, context) {
      if (input.type === 'abort') return finish();
      if (input.type !== 'up' || input.pointer !== pointer) return continueWith(this);
      if (context.isCovered(input.at)) return finish();
      return continueWith(connecting({ point: context.toBoard(input.at) }));
    },
  };
}

/** Board units. Whoever draws something smaller meant to click. */
const SMALLEST_SIDE = 4;

type Drawable = ObjectTemplate<'shape'> | ObjectTemplate<'frame'>;

function inSize(template: Drawable, size: Size): Drawable {
  return template.kind === 'shape'
    ? { ...template, props: { ...template.props, ...size } }
    : { ...template, props: { ...template.props, ...size } };
}

/** Spans the object between two corners. Shift makes it as wide as high. */
function draw(press: PointerInput, start: Point, template: Drawable): Gesture {
  return {
    name: 'draw',
    pansAtEdge: true,
    next(input, context) {
      if (input.type === 'abort') return finish({ type: 'withdraw' });
      if (input.type === 'wait' || input.pointer !== press.pointer) return continueWith(this);
      const { area, guides } = areaFor(input, start, context);
      const isClick = area.width < SMALLEST_SIDE && area.height < SMALLEST_SIDE;
      if (isClick && input.type === 'up') {
        return finish({ type: 'withdraw' }, { type: 'place', template, at: start });
      }
      const width = Math.max(SMALLEST_SIDE, area.width);
      const height = Math.max(SMALLEST_SIDE, area.height);
      const drawn = inSize(template, { width, height });
      const corner = { x: area.x, y: area.y };
      return input.type === 'up'
        ? finish({ type: 'create', template: drawn, corner })
        : continueWith(this, { type: 'draw', template: drawn, corner, guides });
    },
  };
}

/** The corner at the pointer lines up with other objects. */
function areaFor(
  input: PointerInput,
  start: Point,
  context: ToolContext,
): { readonly area: Rect; readonly guides: readonly Guide[] } {
  const pointer = context.toBoard(input.at);
  const end = input.shift ? squared(start, pointer) : pointer;
  const area = rectBetween(start, end);
  if (input.exact || area.width === 0 || area.height === 0) return { area, guides: [] };
  const dragged = { x: end.x < start.x ? -1 : 1, y: end.y < start.y ? -1 : 1 } as const;
  const resized = { objects: [], keepsRatio: input.shift };
  const { by, guides } = context.snapping.resize(area, dragged, resized);
  return { area: rectBetween(start, { x: end.x + by.x, y: end.y + by.y }), guides };
}

/** The corner of the square with the longer one of both sides. */
function squared(start: Point, end: Point): Point {
  const way = { x: end.x - start.x, y: end.y - start.y };
  const side = Math.max(Math.abs(way.x), Math.abs(way.y));
  return {
    x: start.x + (way.x < 0 ? -side : side),
    y: start.y + (way.y < 0 ? -side : side),
  };
}

const NARROWEST_TEXT = 40;

function spanText(press: PointerInput, start: Point, template: ObjectTemplate<'text'>): Gesture {
  return {
    name: 'draw',
    pansAtEdge: true,
    next(input, context) {
      if (input.type === 'abort') return finish({ type: 'marquee', area: null });
      if (input.type === 'wait' || input.pointer !== press.pointer) return continueWith(this);
      const area = rectBetween(start, context.toBoard(input.at));
      if (input.type !== 'up') return continueWith(this, { type: 'marquee', area });
      const width = Math.round(Math.max(NARROWEST_TEXT, area.width));
      const props = { ...template.props, width, sizing: 'fixed' as const };
      return finish(
        { type: 'marquee', area: null },
        { type: 'create', template: { ...template, props }, corner: { x: area.x, y: area.y } },
      );
    },
  };
}
