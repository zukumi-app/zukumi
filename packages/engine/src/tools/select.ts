import { rectBetween, type Id, type Point } from '@zukumi/model';
import type { ObjectTemplate } from '../contract.ts';
import { connect } from './connect.ts';
import { giving } from './give.ts';
import { pan } from './navigate.ts';
import { carryNew } from './place.ts';
import { reshape } from './reshape.ts';
import {
  type Begin,
  continueWith,
  type Effect,
  finish,
  type FoundAssignees,
  type FoundCaption,
  type FoundCheck,
  type FoundGrip,
  type Gesture,
  handleTolerance,
  hasMoved,
  isLongPress,
  nextOnLine,
  objectTolerance,
  type PointerInput,
  type Step,
  type ToolContext,
  type ToolInput,
} from './tool.ts';

/** Selecting, moving, resizing, and opening a text. */
export const select: Begin = (press, context) => {
  if (context.picks) return continueWith(picking(press));
  return onHandle(press, context) ?? onMark(press, context) ?? onObject(press, context);
};

/** A handle of what is selected, or a point where connectors begin. */
function onHandle(press: PointerInput, context: ToolContext): Step | null {
  if (context.readOnly) return null;
  const tolerance = handleTolerance[press.device];
  const found = context.gripAt(press.at, tolerance);
  if (found !== null && !isAdding(press, found, context)) return reshape(press, found, context);
  const point = context.connectionPointAt(press.at, tolerance);
  return point === null ? null : continueWith(connect(press, point));
}

/** Whoever adds to the selection means the whole object, not the line below the pointer. */
function isAdding(
  { adds }: PointerInput,
  { object }: FoundGrip,
  { selection }: ToolContext,
): boolean {
  return adds && object !== null && !selection.includes(object);
}

/** A box to tick, or the name of a person. Whoever chooses several objects means the whole object. */
function onMark(press: PointerInput, context: ToolContext): Step | null {
  if (press.adds || context.multiSelect) return null;
  const check = context.checkAt(press.at);
  if (check !== null) return continueWith(ticking(press, check));
  const found = context.assigneeAt(press.at);
  if (found === null) return null;
  return continueWith(naming(press, found, context.selection.includes(found.object)));
}

function onObject(press: PointerInput, context: ToolContext): Step {
  // A drag with Ctrl or ⌘ takes the same along, only without snapping.
  const isWhole = press.shift || context.multiSelect;
  const caption = isWhole ? null : context.captionAt(press.at);
  const target = caption?.object ?? targetOf(press, context);
  const wasSelected = target !== null && context.selection.includes(target);
  const taken = isWhole || target === null ? null : takenFrom(target, wasSelected, context);
  const state = { press, target, wasSelected, taken, caption };
  return target !== null && selectsAtOnce(state, context)
    ? continueWith(pressed(state), { type: 'select', objects: unitAt(target, context) })
    : continueWith(pressed(state));
}

/** Once it is selected, a pad moves like everything else, unless it is fixed. */
function takenFrom(target: Id, wasSelected: boolean, context: ToolContext): Press['taken'] {
  return !wasSelected || context.isFixed(target) ? context.noteFrom(target) : null;
}

/** With the mouse the press already selects, so that a drag takes the object along at once. */
function selectsAtOnce(
  { press, taken, wasSelected }: Press,
  { multiSelect }: ToolContext,
): boolean {
  return press.device !== 'touch' && taken === null && !wasSelected && !press.adds && !multiSelect;
}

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

/**
 * A click on the name of somebody in charge offers others, a drag takes this person off. The number
 * of all those without a circle names nobody to take, so it moves the object.
 */
function naming(
  press: PointerInput,
  { object, people }: FoundAssignees,
  wasSelected: boolean,
): Gesture {
  const [person, ...others] = people;
  return {
    name: 'none',
    waits: press.device !== 'mouse',
    next(input, context) {
      if (input.type === 'abort') return finish();
      if (input.type === 'wait') return rested(this, press, input, context);
      if (input.pointer !== press.pointer) return continueWith(this);
      if (input.type === 'up') return clickOnName({ press, object, wasSelected }, context);
      if (!hasMoved(press, input)) return continueWith(this);
      const pansView = press.device === 'touch' && !context.selection.includes(object);
      if (pansView) return pan(press).next(input, context);
      if (person === undefined || others.length > 0) {
        const meant = { press, target: object, wasSelected, taken: null, caption: null };
        return beginDrag(meant, input, context);
      }
      return finish({
        type: 'take_assignee',
        object,
        person,
        pointer: press.pointer,
        at: input.at,
      });
    },
  };
}

function clickOnName(
  { press, object, wasSelected }: Pick<Press, 'press' | 'wasSelected'> & { readonly object: Id },
  context: ToolContext,
): Step {
  if (!context.asksAssignee) {
    const meant = { press, target: object, wasSelected, taken: null, caption: null };
    return finish(...click(meant, context));
  }
  // Somebody else may have changed it meanwhile.
  const isSame = context.assigneeAt(press.at)?.object === object;
  return isSame ? finish({ type: 'choose_assignee', object, at: press.at }) : finish();
}

/** A click on a box ticks it. It neither selects the object nor takes it along. */
function ticking(press: PointerInput, check: FoundCheck): Gesture {
  return {
    name: 'none',
    waits: press.device !== 'mouse',
    next(input, context) {
      if (input.type === 'abort') return finish();
      if (input.type === 'wait') return rested(this, press, input, context);
      if (input.pointer !== press.pointer) return continueWith(this);
      if (input.type === 'up') {
        // Lines that others add or remove meanwhile put another item in its place.
        const isSame = isSameCheck(context.checkAt(press.at), check);
        return isSame ? finish({ type: 'check', ...check }) : finish();
      }
      if (!hasMoved(press, input)) return continueWith(this);
      // A finger moves the view, wherever it begins.
      return press.device === 'touch' ? pan(press).next(input, context) : finish();
    },
  };
}

function isSameCheck(found: FoundCheck | null, check: FoundCheck): boolean {
  return (
    found?.object === check.object &&
    found.field === check.field &&
    found.paragraph === check.paragraph &&
    found.paragraphs === check.paragraphs
  );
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

/** A finger or a pen that stays in place for a while opens the menu. */
function rested(
  gesture: Gesture,
  press: PointerInput,
  input: Extract<ToolInput, { type: 'wait' }>,
  context: ToolContext,
): Step {
  if (!isLongPress(press, input)) return continueWith(gesture);
  return finish(...selectForMenu(press, context), { type: 'menu', at: press.at });
}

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
        case 'wait':
          return rested(this, press, input, context);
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

function click(state: Press, context: ToolContext): Effect[] {
  const { press, target, wasSelected, caption } = state;
  if (press.adds || context.multiSelect) return clickToAdd(state, context);
  if (target === null) return [{ type: 'select', objects: [] }];

  const unit = unitAt(target, context);
  const isAlone = wasSelected && context.selection.length === unit.length;
  const next = isAlone && caption === null ? nextBelow(target, unit, press, context) : null;
  if (next !== null) return [{ type: 'select', objects: unitAt(next, context) }];
  if (isOpening(press, isAlone)) return open(target, unit, press, context);
  // Also if it is selected already, because now it is selected with the pointer.
  const selects: Effect = { type: 'select', objects: unit };
  return caption === null ? [selects] : [selects, { type: 'choose_caption', ...caption }];
}

/** A finger opens with the second tap, however long that takes. */
function isOpening({ device, clicks }: PointerInput, isAlone: boolean): boolean {
  return device === 'touch' ? isAlone : clicks === 2;
}

/** The next connector on the same line. A double click with the mouse opens this one instead. */
function nextBelow(
  target: Id,
  unit: readonly Id[],
  press: PointerInput,
  context: ToolContext,
): Id | null {
  const goesOn = unit.length === 1 && (press.device === 'touch' || press.clicks === 1);
  return goesOn ? nextOnLine(target, context) : null;
}

/** Adds to the selection, or takes out what is selected already. */
function clickToAdd({ target, wasSelected }: Press, context: ToolContext): Effect[] {
  if (target === null) return [];
  const { selection } = context;
  const unit = unitAt(target, context);
  const objects = wasSelected
    ? selection.filter((id) => !unit.includes(id))
    : [...selection, ...unit];
  return [{ type: 'select', objects }];
}

/** A group opens first, and then the text of a single object. */
function open(
  target: Id,
  unit: readonly Id[],
  press: PointerInput,
  { readOnly }: ToolContext,
): Effect[] {
  const selects: Effect = { type: 'select', objects: [target] };
  const writes = unit.length === 1 && !readOnly;
  return writes ? [selects, { type: 'write', object: target, at: press.at }] : [selects];
}

function beginDrag(state: Press, input: PointerInput, context: ToolContext): Step {
  const { press, target, taken } = state;
  if (taken !== null) return carryNew(taken, press.pointer).next(input, context);
  // What is locked or protected often is the ground for other objects.
  if (target === null || (!context.readOnly && context.isFixed(target))) {
    return dragGround(press, input, context);
  }
  return mayTake(state, context)
    ? dragObject(state, target, input, context)
    : pan(press).next(input, context);
}

/** A finger first has to select an object before it can move it, otherwise it moves the view. */
function mayTake({ press, wasSelected }: Press, { readOnly }: ToolContext): boolean {
  return !readOnly && (press.device !== 'touch' || wasSelected);
}

function dragGround(press: PointerInput, input: PointerInput, context: ToolContext): Step {
  if (press.device === 'touch' && !context.multiSelect) return pan(press).next(input, context);
  const adds = press.adds || context.multiSelect;
  return marquee(press, context, adds ? context.selection : []).next(input, context);
}

function dragObject(
  { press, wasSelected, caption }: Press,
  target: Id,
  input: PointerInput,
  context: ToolContext,
): Step {
  const unit = wasSelected ? [] : unitAt(target, context);
  if (caption !== null) {
    const step = slide(press, caption, context).next(input, context);
    const selects: Effect = { type: 'select', objects: unit };
    return wasSelected ? step : { ...step, effects: [selects, ...step.effects] };
  }
  const objects = wasSelected || press.shift ? [...context.selection, ...unit] : unit;
  const step = moving(press, context, objects).next(input, context);
  return { ...step, effects: [{ type: 'lift', objects }, ...step.effects] };
}

function moving(press: PointerInput, context: ToolContext, objects: readonly Id[]): Gesture {
  const carried = carry(press, context, objects);
  const [only, second] = objects;
  if (only === undefined || second !== undefined || !context.isGivable(only)) return carried;
  const ground = context.takerAt(press.at);
  return giving(carried, { figure: only, pointer: press.pointer, ground });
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
