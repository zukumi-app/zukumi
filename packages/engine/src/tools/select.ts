import type { Id, Point } from '@zukumi/model';
import type { ObjectTemplate } from '../contract.ts';
import { rectBetween } from '../geometry.ts';
import { connect } from './connect.ts';
import { pan } from './navigate.ts';
import { carryNew } from './place.ts';
import { reshape } from './reshape.ts';
import {
  type Begin,
  continueWith,
  type Effect,
  finish,
  type FoundCaption,
  type FoundCheck,
  type Gesture,
  handleTolerance,
  hasMoved,
  LONG_PRESS,
  nextOnLine,
  objectTolerance,
  type PointerInput,
  type Step,
  type ToolContext,
} from './tool.ts';

/** Selecting, moving, resizing, and opening a text. */
export const select: Begin = (press, context) => {
  if (press.device === 'touch' && context.penInUse) return continueWith(pan(press));
  if (context.picks) return continueWith(picking(press));

  const found = context.readOnly ? null : context.gripAt(press.at, handleTolerance[press.device]);
  if (found !== null) return reshape(press, found, context);
  const tolerance = handleTolerance[press.device];
  const point = context.readOnly ? null : context.connectionPointAt(press.at, tolerance);
  if (point !== null) return continueWith(connect(press, point));
  // Whoever chooses several objects means the whole object.
  const check = press.adds || context.multiSelect ? null : context.checkAt(press.at);
  if (check !== null) return continueWith(ticking(press, check));
  const assigned = press.adds || context.multiSelect ? null : context.assigneeAt(press.at);
  if (assigned !== null) {
    return continueWith(naming(press, assigned, context.selection.includes(assigned)));
  }

  // A drag with Ctrl or ⌘ takes the same along, only without snapping.
  const isWhole = press.shift || context.multiSelect;
  const caption = isWhole ? null : context.captionAt(press.at);
  const target = caption?.object ?? targetOf(press, context);
  const wasSelected = target !== null && context.selection.includes(target);
  // Once it is selected, a pad moves like everything else, unless it is fixed.
  const gives = target !== null && !isWhole;
  const isTaking = gives && (!wasSelected || context.isFixed(target));
  const taken = isTaking ? context.noteFrom(target) : null;
  const gesture = pressed({ press, target, wasSelected, taken, caption });
  // With the mouse the press already selects, so that a drag takes the object along at once.
  const selectsNow =
    press.device !== 'touch' &&
    target !== null &&
    taken === null &&
    !wasSelected &&
    !press.adds &&
    !context.multiSelect;
  return selectsNow
    ? continueWith(gesture, { type: 'select', objects: unitAt(target, context) })
    : continueWith(gesture);
};

/** A click names an object, a drag moves the view. */
function picking(press: PointerInput): Gesture {
  return {
    name: 'none',
    next(input, context) {
      if (input.type === 'abort') return finish();
      if (input.type === 'wait' || input.pointer !== press.pointer) return continueWith(this);
      if (hasMoved(press, input)) return pan(press).next(input, context);
      if (input.type !== 'up') return continueWith(this);
      const object = targetOf(press, context);
      return object === null ? finish() : finish({ type: 'pick', object });
    },
  };
}

/** A click on the name of the person in charge offers others, a drag takes the person off. */
function naming(press: PointerInput, object: Id, wasSelected: boolean): Gesture {
  return {
    name: 'none',
    waits: press.device !== 'mouse',
    next(input, context) {
      if (input.type === 'abort') return finish();
      if (input.type === 'wait') {
        const isLong = press.device !== 'mouse' && input.time - press.time >= LONG_PRESS;
        if (!isLong) return continueWith(this);
        return finish(...selectForMenu(press, context), { type: 'menu', at: press.at });
      }
      if (input.pointer !== press.pointer) return continueWith(this);
      if (input.type === 'up') {
        if (!context.asksAssignee) {
          const meant = { press, target: object, wasSelected, taken: null, caption: null };
          return finish(...click(meant, context));
        }
        // Somebody else may have changed it meanwhile.
        const isSame = context.assigneeAt(press.at) === object;
        return isSame ? finish({ type: 'choose_assignee', object, at: press.at }) : finish();
      }
      if (!hasMoved(press, input)) return continueWith(this);
      const pansView = press.device === 'touch' && !context.selection.includes(object);
      if (pansView) return pan(press).next(input, context);
      return finish({ type: 'take_assignee', object, pointer: press.pointer, at: input.at });
    },
  };
}

/** A click on a box ticks it. It neither selects the object nor takes it along. */
function ticking(press: PointerInput, check: FoundCheck): Gesture {
  return {
    name: 'none',
    waits: press.device !== 'mouse',
    next(input, context) {
      if (input.type === 'abort') return finish();
      if (input.type === 'wait') {
        const isLong = press.device !== 'mouse' && input.time - press.time >= LONG_PRESS;
        if (!isLong) return continueWith(this);
        return finish(...selectForMenu(press, context), { type: 'menu', at: press.at });
      }
      if (input.pointer !== press.pointer) return continueWith(this);
      if (input.type === 'up') {
        // Lines that others add or remove meanwhile put another item in its place.
        const found = context.checkAt(press.at);
        const isSame =
          found?.object === check.object &&
          found.field === check.field &&
          found.paragraph === check.paragraph &&
          found.paragraphs === check.paragraphs;
        return isSame ? finish({ type: 'check', ...check }) : finish();
      }
      if (!hasMoved(press, input)) return continueWith(this);
      // A finger moves the view, wherever it begins.
      return press.device === 'touch' ? pan(press).next(input, context) : finish();
    },
  };
}

/** The right button moves the view, and opens the menu if the pointer stays in place. */
export const menuOrPan: Begin = (press) =>
  continueWith({
    name: 'none',
    next(input, context) {
      if (input.type === 'abort') return finish();
      if (input.type === 'move' && hasMoved(press, input)) return pan(press).next(input, context);
      if (input.type !== 'up') return continueWith(this);
      return finish(...selectForMenu(press, context), { type: 'menu', at: press.at });
    },
  });

/** The menu refers to what lies under the pointer. */
function selectForMenu(press: PointerInput, context: ToolContext): Effect[] {
  const target = targetOf(press, context);
  if (target !== null && context.selection.includes(target)) return [];
  return [{ type: 'select', objects: target === null ? [] : unitAt(target, context) }];
}

function unitAt(target: Id, context: ToolContext): readonly Id[] {
  return context.unitOf(target, new Set(context.selection));
}

function targetOf(press: PointerInput, context: ToolContext): Id | null {
  const tolerance = objectTolerance[press.device] / context.zoom;
  const found = context.objectAt(context.toBoard(press.at), tolerance);
  const [only, second] = context.selection;
  if (found === null || only === undefined || second !== undefined) return found;
  // A selected connector stays the one that is meant, also below others.
  return context.onSameLine(found).includes(only) ? only : found;
}

interface Press {
  readonly press: PointerInput;
  readonly target: Id | null;
  readonly wasSelected: boolean;
  /** What a drag takes along instead of the object itself. */
  readonly taken: ObjectTemplate<'note'> | null;
  /** What a drag moves along the object. */
  readonly caption: FoundCaption | null;
}

function pressed(state: Press): Gesture {
  const { press } = state;
  return {
    name: 'none',
    waits: press.device !== 'mouse',
    next(input, context) {
      switch (input.type) {
        case 'abort':
          return finish();
        case 'wait': {
          const isLong = press.device !== 'mouse' && input.time - press.time >= LONG_PRESS;
          if (!isLong) return continueWith(this);
          return finish(...selectForMenu(press, context), { type: 'menu', at: press.at });
        }
        case 'down':
          return continueWith(this);
        case 'move':
          if (input.pointer !== press.pointer || !hasMoved(press, input)) return continueWith(this);
          return beginDrag(state, input, context);
        case 'up':
          if (input.pointer !== press.pointer) return continueWith(this);
          return finish(...click(state, context));
      }
    },
  };
}

function click({ press, target, wasSelected, caption }: Press, context: ToolContext): Effect[] {
  const { selection, multiSelect, readOnly } = context;
  const unit = target === null ? [] : unitAt(target, context);
  if (press.adds || multiSelect) {
    if (target === null) return [];
    const objects = wasSelected
      ? selection.filter((id) => !unit.includes(id))
      : [...selection, ...unit];
    return [{ type: 'select', objects }];
  }
  if (target === null) return [{ type: 'select', objects: [] }];

  const isAlone = wasSelected && selection.length === unit.length;
  const isTouch = press.device === 'touch';
  const goesOn = isAlone && unit.length === 1 && caption === null;
  const next = goesOn && (isTouch || press.clicks === 1) ? nextOnLine(target, context) : null;
  if (next !== null) return [{ type: 'select', objects: unitAt(next, context) }];
  const opens = isTouch ? isAlone : press.clicks === 2;
  // Also if it is selected already, because now it is selected with the pointer.
  if (!opens) {
    const chooses: Effect[] = caption === null ? [] : [{ type: 'choose_caption', ...caption }];
    return [{ type: 'select', objects: unit }, ...chooses];
  }
  // A group opens first, and then the text of a single object.
  const select: Effect = { type: 'select', objects: [target] };
  const writes = unit.length === 1 && !readOnly;
  return writes ? [select, { type: 'write', object: target, at: press.at }] : [select];
}

function beginDrag(
  { press, target, wasSelected, taken, caption }: Press,
  input: PointerInput,
  context: ToolContext,
): Step {
  if (taken !== null) return carryNew(taken, press.pointer).next(input, context);
  const { device } = press;
  const isFixed = target !== null && !context.readOnly && context.isFixed(target);
  // A finger first has to select an object before it can move it, otherwise it moves the view.
  const moves =
    target !== null && !isFixed && !context.readOnly && (device !== 'touch' || wasSelected);
  if (moves && caption !== null) {
    const step = slide(press, caption, context).next(input, context);
    const selects: Effect = { type: 'select', objects: unitAt(target, context) };
    return wasSelected ? step : { ...step, effects: [selects, ...step.effects] };
  }
  if (moves) {
    const unit = wasSelected ? [] : unitAt(target, context);
    const objects = wasSelected || press.shift ? [...context.selection, ...unit] : unit;
    const step = carry(press, context, objects).next(input, context);
    return { ...step, effects: [{ type: 'lift', objects }, ...step.effects] };
  }
  // What is locked or protected often is the ground for other objects.
  const isGround = target === null || isFixed;
  const marks = isGround && (device !== 'touch' || context.multiSelect);
  if (marks) {
    const adds = press.adds || context.multiSelect;
    return marquee(press, context, adds ? context.selection : []).next(input, context);
  }
  return pan(press).next(input, context);
}

/** Offsets are measured on the board, so that they stay right if the view moves meanwhile. */
function carry(press: PointerInput, context: ToolContext, objects: readonly Id[]): Gesture {
  const start = context.toBoard(press.at);
  return {
    name: 'move',
    pansAtEdge: true,
    next(input, current) {
      if (input.type === 'abort') return finish({ type: 'put_back' });
      if (input.type === 'wait' || input.pointer !== press.pointer) return continueWith(this);
      const now = current.toBoard(input.at);
      const way = { x: now.x - start.x, y: now.y - start.y };
      const move = movement(input, way, objects, current);
      return input.type === 'up' ? finish(move, { type: 'lay_down' }) : continueWith(this, move);
    },
  };
}

/** Moves a text along its connector and away from the line. With Ctrl or ⌘ it does not jump back onto it. */
function slide(press: PointerInput, caption: FoundCaption, context: ToolContext): Gesture {
  const from = context.toBoard(press.at);
  return {
    name: 'move',
    pansAtEdge: true,
    next(input, current) {
      if (input.type === 'abort') return finish({ type: 'cancel_reshape' });
      if (input.type === 'wait' || input.pointer !== press.pointer) return continueWith(this);
      const move: Effect = {
        type: 'move_caption',
        ...caption,
        from,
        to: current.toBoard(input.at),
        isExact: input.exact,
      };
      return input.type === 'up'
        ? finish(move, { type: 'finish_reshape' }, { type: 'choose_caption', ...caption })
        : continueWith(this, move);
    },
  };
}

/** Shift keeps to one axis, Alt takes copies along, and Ctrl or ⌘ moves without snapping. */
function movement(
  { shift, exact, alt }: PointerInput,
  way: Point,
  objects: readonly Id[],
  { snapping }: ToolContext,
): Effect {
  const isAcross = Math.abs(way.x) >= Math.abs(way.y);
  const [x, y] = [!shift || isAcross ? 1 : 0, !shift || !isAcross ? 1 : 0];
  const wanted = { x: way.x * x, y: way.y * y };
  if (exact) return { type: 'carry', by: wanted, guides: [], copies: alt };
  const { by, guides } = snapping.move(objects, wanted, alt);
  return {
    type: 'carry',
    by: { x: wanted.x + by.x * x, y: wanted.y + by.y * y },
    guides: guides.filter(({ axis }) => (axis === 'x' ? x : y) === 1),
    copies: alt,
  };
}

function marquee(press: PointerInput, context: ToolContext, before: readonly Id[]): Gesture {
  const start = context.toBoard(press.at);
  const selected = new Set(before);
  return {
    name: 'marquee',
    pansAtEdge: true,
    next(input, current) {
      if (input.type === 'abort') {
        return finish({ type: 'marquee', area: null }, { type: 'select', objects: before });
      }
      if (input.type === 'wait' || input.pointer !== press.pointer) return continueWith(this);
      const area = rectBetween(start, current.toBoard(input.at));
      const found = current.objectsIn(area).flatMap((id) => current.unitOf(id, selected));
      const objects = [...new Set([...before, ...found])];
      const selects: Effect = { type: 'select', objects };
      return input.type === 'up'
        ? finish({ type: 'marquee', area: null }, selects)
        : continueWith(this, { type: 'marquee', area }, selects);
    },
  };
}
