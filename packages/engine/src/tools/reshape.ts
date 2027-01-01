import { later } from '../later/index.ts';
import {
  resizedTo,
  snapAngle,
  stepAngle,
  type Handle,
  type Id,
  type Point,
  type TurnedRect,
} from '@zukumi/model';
import type { Size } from '../geometry.ts';
import { placeOfHandle } from '../kinds/reshaping.ts';
import { reconnect } from './connect.ts';
import type { DraggedEdges, Guide } from '../snapping/snap.ts';
import {
  continueWith,
  type Effect,
  finish,
  type FoundGrip,
  type Gesture,
  type Grip,
  isLineGrip,
  isLinePointGrip,
  type PointerInput,
  type Reshapable,
  type Step,
  type ToolContext,
} from './tool.ts';

/** Distance in CSS pixels from which a size snaps. */
const SNAP = 5;

/** Changes the size of an object, or turns it. */
export function reshape(
  press: PointerInput,
  { object, grip }: FoundGrip,
  context: ToolContext,
): Step {
  if (object === null) return scale(press, grip, context);
  if (grip === 'start' || grip === 'end' || isLinePointGrip(grip)) {
    return continueWith(reconnect(press, { object, grip }, context));
  }
  if (isLineGrip(grip)) return later().rearrange(press, { object, grip }, context);
  const before = context.reshapingOf(object);
  if (before === null) return finish();
  const start = context.toBoard(press.at);
  return continueWith(
    grip === 'turn'
      ? turning(press, start, object, before.box)
      : resizing(press, start, { object, handle: grip }, before),
  );
}

/** The opposite corner or side stays. Shift keeps the proportions, some kinds always do. */
function resizing(
  press: PointerInput,
  start: Point,
  { object, handle }: { readonly object: Id; readonly handle: Handle },
  { box, heights, widths, cornerHeights, ...reshaping }: Reshapable,
): Gesture {
  const limits = isCorner(handle) ? reshaping.cornerLimits : reshaping.limits;
  const at = placeOfHandle(box, handle);
  // Hardly anyone hits the handle exactly.
  const grabbed = { x: start.x - at.x, y: start.y - at.y };
  return following(press, 'scale', showing(object), (input, context) => {
    const pointer = context.toBoard(input.at);
    const to = { x: pointer.x - grabbed.x, y: pointer.y - grabbed.y };
    if (widths.length > 0 && !isCorner(handle)) {
      return { box: withWidthNear(widths, box, handle, to), guides: [] };
    }
    if (cornerHeights.length > 0 && isCorner(handle)) {
      return { box: withHeightNear(cornerHeights, box, handle, to), guides: [] };
    }
    const keepsRatio = limits.keepsRatio || input.shift;
    const resized = resizedTo(box, handle, to, { ...limits, keepsRatio });
    if (input.exact) return { box: resized, guides: [] };
    const near = nearest(heights, resized.height);
    if (near !== null && Math.abs(near - resized.height) * context.zoom <= SNAP) {
      return { box: withHeight(near, box, handle, to), guides: [] };
    }
    // The edges of a turned object do not run along those of others.
    if (box.rotation !== 0) return { box: resized, guides: [] };
    const { by, guides } = context.snapping.resize(resized, edgesAt(handle), {
      objects: [object],
      keepsRatio,
    });
    const corner = placeOfHandle(resized, handle);
    const target = { x: corner.x + by.x, y: corner.y + by.y };
    return { box: resizedTo(box, handle, target, { ...limits, keepsRatio }), guides };
  });
}

/** Jumps to the closest of the heights in proportion, whatever keys are held. */
function withHeightNear(
  heights: readonly number[],
  box: TurnedRect,
  handle: Handle,
  to: Point,
): TurnedRect {
  const { height: wanted } = resizedTo(box, handle, to, { keepsRatio: true, ...unlimited });
  return withHeight(nearest(heights, wanted) ?? box.height, box, handle, to);
}

/** Exactly this height, with the width in proportion. The opposite corner stays. */
function withHeight(height: number, box: TurnedRect, handle: Handle, to: Point): TurnedRect {
  const size = { width: (height / box.height) * box.width, height };
  return resizedTo(box, handle, to, { keepsRatio: true, least: size, most: size });
}

const unlimited = { least: { width: 0, height: 0 }, most: { width: Infinity, height: Infinity } };

/** Jumps to the closest of the widths, whatever keys are held. */
function withWidthNear(
  widths: readonly number[],
  box: TurnedRect,
  handle: Handle,
  to: Point,
): TurnedRect {
  const { width: wanted, height } = resizedTo(box, handle, to, { keepsRatio: false, ...unlimited });
  const size = { width: nearest(widths, wanted) ?? box.width, height };
  return resizedTo(box, handle, to, { keepsRatio: false, least: size, most: size });
}

/** Turns around the middle by as much as the pointer has gone around it. */
function turning(press: PointerInput, start: Point, object: Id, box: TurnedRect): Gesture {
  const pivot = pivotOf(box);
  const angleOf = ({ x, y }: Point): number => Math.atan2(y - pivot.y, x - pivot.x);
  return following(press, 'turn', showing(object), (input, context) => {
    const way = angleOf(context.toBoard(input.at)) - angleOf(start);
    const rotation = angleFor(box.rotation + (way * 180) / Math.PI, input);
    return { box: { ...box, rotation }, guides: [] };
  });
}

function angleFor(wanted: number, { shift, exact }: PointerInput): number {
  if (shift) return stepAngle(wanted);
  return exact ? wanted : snapAngle(wanted);
}

function edgesAt(handle: Handle): DraggedEdges {
  return { x: sideAt(handle, 'left', 'right'), y: sideAt(handle, 'top', 'bottom') };
}

function sideAt(
  handle: Handle,
  before: 'left' | 'top',
  after: 'right' | 'bottom',
): DraggedEdges['x'] {
  if (handle.includes(after)) return 1;
  return handle.includes(before) ? -1 : 0;
}

function nearest(values: readonly number[], to: number): number | null {
  return values.reduce<number | null>(
    (best, value) => (best === null || Math.abs(value - to) < Math.abs(best - to) ? value : best),
    null,
  );
}

/** Makes all selected objects larger or smaller together. The opposite corner stays. */
function scale(press: PointerInput, grip: Grip, context: ToolContext): Step {
  const { scalable, selection: objects } = context;
  if (scalable === null || !isCorner(grip)) return finish();
  const { rect, least, most } = scalable;
  const box: TurnedRect = { ...rect, rotation: 0, turnsAround: 'center' };
  const sizeAt = (factor: number): Size => ({
    width: rect.width * factor,
    height: rect.height * factor,
  });
  const limits = { keepsRatio: true, least: sizeAt(least), most: sizeAt(most) };
  const [start, at] = [context.toBoard(press.at), placeOfHandle(box, grip)];
  const show = ({ box: to, guides }: Reshaped): Effect => ({
    type: 'scale',
    from: rect,
    to,
    guides,
  });
  return continueWith(
    following(press, 'scale', show, (input, current) => {
      const pointer = current.toBoard(input.at);
      const to = { x: at.x + pointer.x - start.x, y: at.y + pointer.y - start.y };
      const resized = resizedTo(box, grip, to, limits);
      if (input.exact) return { box: resized, guides: [] };
      const { by, guides } = current.snapping.resize(resized, edgesAt(grip), {
        objects,
        keepsRatio: true,
      });
      const corner = placeOfHandle(resized, grip);
      const target = { x: corner.x + by.x, y: corner.y + by.y };
      return { box: resizedTo(box, grip, target, limits), guides };
    }),
  );
}

function isCorner(grip: Grip): grip is Handle {
  return grip.includes('-');
}

const showing =
  (object: Id) =>
  (reshaped: Reshaped): Effect => ({ type: 'reshape', object, ...reshaped });

interface Reshaped {
  readonly box: TurnedRect;
  readonly guides: readonly Guide[];
}

export function following<T>(
  press: PointerInput,
  name: Gesture['name'],
  show: (reshaped: T) => Effect,
  reshapedBy: (input: PointerInput, context: ToolContext) => T,
): Gesture {
  return {
    name,
    pansAtEdge: true,
    next(input, context) {
      if (input.type === 'abort') return finish({ type: 'cancel_reshape' });
      if (input.type === 'wait' || input.pointer !== press.pointer) return continueWith(this);
      const change = show(reshapedBy(input, context));
      return input.type === 'up'
        ? finish(change, { type: 'finish_reshape' })
        : continueWith(this, change);
    },
  };
}

function pivotOf(box: TurnedRect): Point {
  if (box.turnsAround === 'origin') return { x: box.x, y: box.y };
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
