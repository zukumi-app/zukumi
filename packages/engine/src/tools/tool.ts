import type { Handle, Id, Point, Rect, ResizeLimits, Side, TurnedRect } from '@zukumi/model';
import type { GestureName, LineName, ObjectTemplate } from '../contract.ts';
import type { Reshaping } from '../kinds/reshaping.ts';
import type { DraggedEdges, Guide, Snap } from '../snapping/snap.ts';

export type Device = 'mouse' | 'touch' | 'pen';

/** Where a pointer has been, and how firmly it pressed, from 0 to 1. */
export interface PointerPlace {
  readonly at: Point;
  readonly pressure: number;
}

/** What a person does with a pointer. All points are CSS pixels within the canvas. */
export interface PointerInput {
  readonly type: 'down' | 'move' | 'up';
  readonly pointer: number;
  readonly device: Device;
  /** 0 main, 1 middle, 2 right. */
  readonly button: number;
  readonly at: Point;
  /** Every place since the last report, up to this one. A quick pen has several of them. */
  readonly trail: readonly PointerPlace[];
  readonly shift: boolean;
  /** Ctrl, or ⌘ on a Mac, keeps things from snapping. */
  readonly exact: boolean;
  readonly alt: boolean;
  /** A key is pressed with which a click extends the selection. */
  readonly adds: boolean;
  /** How many presses in a row at the same place, starting with 1. */
  readonly clicks: number;
  readonly time: number;
}

export type ToolInput =
  | PointerInput
  /** Time passes while the pointer rests. */
  | { readonly type: 'wait'; readonly time: number }
  | { readonly type: 'abort' };

export type ConnectorEndGrip = 'start' | 'end';
/** A point a connector leads through, or a gap that takes a new one. Both are counted from the start. */
export type LinePointGrip = `${'point' | 'gap'}-${string}`;
export type ConnectorGrip = ConnectorEndGrip | LinePointGrip;

/** What an object consists of, by the name of the collection in its properties. */
export type LineKind = 'lanes' | 'rows' | 'columns';
/** The size or the place of a lane, a row or a column, or the length of all lanes. */
export type LineGrip = 'length' | `${'size' | 'order'}/${LineKind}/${Id}`;

/** Where a selected object can be taken to change its size, its angle, its way, or its parts. */
export type Grip = Handle | 'turn' | ConnectorGrip | LineGrip;

/** Where a connector begins: at an object, on a side if one is chosen, or at a point of the board. */
export type ConnectorStart =
  { readonly object: Id; readonly side: Side | null } | { readonly point: Point };

/** The box of an item in a check list. */
export interface FoundCheck {
  readonly object: Id;
  readonly field: string;
  readonly paragraph: number;
  /** How many paragraphs the text has. */
  readonly paragraphs: number;
  /** As it is now. */
  readonly checked: boolean;
}

/** Those a circle on an object stands for: one person, or all for whom there is no room. */
export interface FoundAssignees {
  readonly object: Id;
  readonly people: readonly Id[];
}

/** A text on a connector that can be moved along it. */
export interface FoundCaption {
  readonly object: Id;
  readonly field: string;
}

export interface FoundGrip {
  /** Null for the frame around several selected objects. */
  readonly object: Id | null;
  readonly grip: Grip;
}

/** An object whose size or angle can be changed. */
export interface Reshapable extends Reshaping {
  readonly box: TurnedRect;
  /** What counts instead when a corner is dragged. */
  readonly cornerLimits: ResizeLimits;
  /** The only heights a corner can be dragged to, if there are any. The proportions stay then. */
  readonly cornerHeights: readonly number[];
}

/** Several selected objects that can be made larger or smaller together. */
export interface Scalable {
  /** Around all of them. */
  readonly rect: Rect;
  /** By which factor, so that every single one keeps a size it may have. */
  readonly least: number;
  readonly most: number;
}

export interface Resized {
  /** Empty for something new. */
  readonly objects: readonly Id[];
  readonly keepsRatio: boolean;
}

/** How far things have to move so that they line up with their neighbours, and what shows it. */
export interface Snapping {
  /** Copies leave the objects themselves where they are. */
  move: (objects: readonly Id[], by: Point, copies: boolean) => Snap;
  place: (template: ObjectTemplate, middle: Point) => Snap;
  /** Where something new begins that is drawn from this point. */
  corner: (point: Point) => Point;
  /** Only the dragged edges line up. */
  resize: (rect: Rect, dragged: DraggedEdges, resized: Resized) => Snap;
}

/** What a gesture may know about the board. */
export interface ToolContext {
  readonly zoom: number;
  readonly selection: readonly Id[];
  readonly readOnly: boolean;
  /** Every tap adds to the selection or takes away from it. */
  readonly multiSelect: boolean;
  /** A click only tells which object was meant. */
  readonly picks: boolean;
  /** A click on the name of a person asks who shall take care of the object. */
  readonly asksAssignee: boolean;
  /** A pen is in use, so fingers only move the view. */
  readonly penInUse: boolean;
  readonly snapping: Snapping;
  toBoard: (point: Point) => Point;
  objectAt: (point: Point, tolerance: number) => Id | null;
  /** What a click on an object selects: itself, or the group around it. */
  unitOf: (object: Id, selected: ReadonlySet<Id>) => readonly Id[];
  /** Connectors that cover each other all the way, from top to bottom, with this one among them. */
  onSameLine: (connector: Id) => readonly Id[];
  isFixed: (object: Id) => boolean;
  gripAt: (point: Point, tolerance: number) => FoundGrip | null;
  /** Null as well if the person may not change the object. */
  checkAt: (point: Point) => FoundCheck | null;
  /** Null as well if the connector cannot be changed. */
  captionAt: (point: Point) => FoundCaption | null;
  /** Who is named by the circle at a point. Null as well if the object cannot be changed. */
  assigneeAt: (point: Point) => FoundAssignees | null;
  /** Whether it is the figure of a person who can be put in charge by dropping it on something. */
  isGivable: (object: Id) => boolean;
  /** What a figure would be dropped on. Null as well if nobody can be put in charge of it. */
  takerAt: (point: Point) => Id | null;
  readonly scalable: Scalable | null;
  /** Where connectors begin, beside an object. */
  connectionPointAt: (
    point: Point,
    tolerance: number,
  ) => { readonly object: Id; readonly side: Side } | null;
  objectsIn: (area: Rect) => Id[];
  /** Place, size and angle of an object, and what may become of them. */
  reshapingOf: (object: Id) => Reshapable | null;
  /** The note a pad gives away right now, null for anything else. */
  noteFrom: (object: Id) => ObjectTemplate<'note'> | null;
  /** Whether something else lies over the canvas at this point. */
  isCovered: (point: Point) => boolean;
}

/** What a gesture wants to happen. Carrying it out is not its business. */
export type Effect =
  | { readonly type: 'pan'; readonly by: Point }
  | { readonly type: 'zoom'; readonly factor: number; readonly anchor: Point }
  | { readonly type: 'select'; readonly objects: readonly Id[] }
  | { readonly type: 'write'; readonly object: Id; readonly at: Point }
  | { readonly type: 'menu'; readonly at: Point }
  | { readonly type: 'pick'; readonly object: Id }
  /** At a point on the board, and the object there. */
  | { readonly type: 'comment'; readonly at: Point; readonly object: Id | null }
  /** Draws with the laser pointer along these points on the board. */
  | { readonly type: 'point'; readonly places: readonly Point[] }
  | { readonly type: 'marquee'; readonly area: Rect | null }
  /** Takes objects in the hand, moves them by an offset from where they lay, and lays them down. */
  | { readonly type: 'lift'; readonly objects: readonly Id[] }
  | {
      readonly type: 'carry';
      readonly by: Point;
      readonly guides: readonly Guide[];
      /** The objects stay, and copies of them are in the hand. */
      readonly copies: boolean;
    }
  | { readonly type: 'lay_down' }
  | { readonly type: 'put_back' }
  /** Gives an object another place, size or angle. Nothing is saved before the end. */
  | {
      readonly type: 'reshape';
      readonly object: Id;
      readonly box: TurnedRect;
      readonly guides: readonly Guide[];
    }
  /** Leads one end of a connector to a point on the board. */
  | {
      readonly type: 'reconnect';
      readonly object: Id;
      readonly end: ConnectorEndGrip;
      readonly to: Point;
      readonly isExact: boolean;
      readonly isInSteps: boolean;
    }
  /** Ticks an item of a check list, or opens it again. */
  | ({ readonly type: 'check' } & FoundCheck)
  /** Asks who shall take care of an object, at a point of the canvas. */
  | { readonly type: 'choose_assignee'; readonly object: Id; readonly at: Point }
  /** Hands one person in charge of an object over to the page, which follows the pointer from now on. */
  | {
      readonly type: 'take_assignee';
      readonly object: Id;
      readonly person: Id;
      readonly pointer: number;
      readonly at: Point;
    }
  /** Marks what a figure would be dropped on. */
  | { readonly type: 'aim'; readonly object: Id | null }
  /** Puts the person of a figure in charge of an object. */
  | { readonly type: 'give'; readonly figure: Id; readonly object: Id }
  /** The keyboard moves this end from now on. */
  | { readonly type: 'choose_end'; readonly object: Id; readonly end: ConnectorEndGrip }
  /** The keyboard moves this text on a connector from now on. */
  | ({ readonly type: 'choose_caption' } & FoundCaption)
  /** Moves a text on a connector by as much as the pointer has moved between two points. */
  | ({
      readonly type: 'move_caption';
      readonly from: Point;
      readonly to: Point;
      readonly isExact: boolean;
    } & FoundCaption)
  /** Lets an end find its place at the object by itself again. */
  | { readonly type: 'loosen'; readonly object: Id; readonly end: ConnectorEndGrip }
  /** Leads a connector elsewhere, by as much as the pointer has moved between two points. */
  | {
      readonly type: 'lead_line';
      readonly object: Id;
      readonly grip: LinePointGrip;
      readonly from: Point;
      readonly to: Point;
    }
  /** The keyboard means this point of a connector from now on. */
  | { readonly type: 'choose_point'; readonly object: Id; readonly point: number }
  /** Takes a lane, a row or a column by its grip, from one point on the board to another. */
  | {
      readonly type: 'rearrange';
      readonly object: Id;
      readonly grip: LineGrip;
      readonly from: Point;
      readonly to: Point;
    }
  /** Makes a row or a column as large as its content needs. */
  | { readonly type: 'fit_line'; readonly object: Id; readonly grip: LineGrip }
  /** The next key means only this row or column. */
  | { readonly type: 'choose_line'; readonly object: Id; readonly line: LineName }
  | { readonly type: 'remove_point'; readonly object: Id; readonly point: number }
  /** Brings all selected objects from one rectangle around them to another. */
  | {
      readonly type: 'scale';
      readonly from: Rect;
      readonly to: Rect;
      readonly guides: readonly Guide[];
    }
  | { readonly type: 'finish_reshape' }
  | { readonly type: 'cancel_reshape' }
  /** Shows a connector to a point on the board. */
  | {
      readonly type: 'connect';
      readonly from: ConnectorStart;
      readonly to: Point;
      readonly isExact: boolean;
      /** Runs in steps of 45 degrees as long as there is no object below. */
      readonly isInSteps: boolean;
    }
  /** At a point of the canvas. */
  | { readonly type: 'finish_connect'; readonly at: Point }
  | { readonly type: 'cancel_connect' }
  /** Adds an equal object on this side, connected and ready to write in. */
  | { readonly type: 'follow'; readonly object: Id; readonly side: Side }
  /** Shows a new object in the hand, with its middle at a point on the board. */
  | {
      readonly type: 'offer';
      readonly template: ObjectTemplate;
      readonly at: Point;
      readonly guides: readonly Guide[];
    }
  | { readonly type: 'withdraw' }
  | { readonly type: 'place'; readonly template: ObjectTemplate; readonly at: Point }
  /** Shows a new object in the size its template has right now, from its top left corner. */
  | {
      readonly type: 'draw';
      readonly template: ObjectTemplate;
      readonly corner: Point;
      readonly guides: readonly Guide[];
    }
  | { readonly type: 'create'; readonly template: ObjectTemplate; readonly corner: Point }
  /** Moves the eraser between two points on the board. */
  | {
      readonly type: 'erase';
      readonly from: Point;
      readonly to: Point;
      readonly radius: number;
    }
  | { readonly type: 'finish_erase' }
  | { readonly type: 'cancel_erase' }
  /** Begins to push aside everything beyond a line on the board. */
  | { readonly type: 'open_room'; readonly axis: 'x' | 'y'; readonly line: number }
  /** Negative to close a gap. Exactly this far, or to the next line of the grid. */
  | { readonly type: 'widen_room'; readonly distance: number; readonly isExact: boolean }
  /** Makes room for a note at a point on the board, all at once. */
  | { readonly type: 'room_for_note'; readonly at: Point }
  | { readonly type: 'finish_room' }
  | { readonly type: 'cancel_room' };

/** A gesture that is going on. Every input leads to the next state, nothing is changed in place. */
export interface Gesture {
  readonly name: GestureName;
  /** The view follows when the pointer comes close to the edge. */
  readonly pansAtEdge?: boolean;
  /** Resting for a while means something. */
  readonly waits?: boolean;
  /** Most likely nothing is meant by it, so a second finger does not count either. */
  readonly rests?: boolean;
  next: (input: ToolInput, context: ToolContext) => Step;
}

export interface Step {
  /** Null when the gesture is over. */
  readonly gesture: Gesture | null;
  readonly effects: readonly Effect[];
}

/** A tool decides which gesture a press begins. */
export type Begin = (press: PointerInput, context: ToolContext) => Step;

/** The connector below on the same line, and after the lowest the top one again. Null without another. */
export function nextOnLine(connector: Id, context: ToolContext): Id | null {
  const line = context.onSameLine(connector);
  const next = line[(line.indexOf(connector) + 1) % line.length];
  return next === undefined || next === connector ? null : next;
}

export function continueWith(gesture: Gesture, ...effects: Effect[]): Step {
  return { gesture, effects };
}

export function finish(...effects: Effect[]): Step {
  return { gesture: null, effects };
}

export const dragThreshold: Readonly<Record<Device, number>> = { mouse: 4, pen: 4, touch: 10 };
export const objectTolerance: Readonly<Record<Device, number>> = { mouse: 6, pen: 6, touch: 22 };
export const handleTolerance: Readonly<Record<Device, number>> = { mouse: 12, pen: 12, touch: 22 };
export const LONG_PRESS = 550;

/** The mouse has a button of its own for the menu. */
export function isLongPress(
  { device, time }: PointerInput,
  now: Extract<ToolInput, { type: 'wait' }>,
): boolean {
  return device !== 'mouse' && now.time - time >= LONG_PRESS;
}

export function isLineGrip(grip: Grip): grip is LineGrip {
  return grip === 'length' || grip.includes('/');
}

export function isLinePointGrip(grip: Grip): grip is LinePointGrip {
  return /^(?:point|gap)-/.test(grip);
}

export function linePointOf(grip: LinePointGrip): {
  readonly index: number;
  readonly isNew: boolean;
} {
  const [kind, index] = grip.split('-');
  return { index: Number(index), isNew: kind === 'gap' };
}

const NO_SNAP: Snap = { by: { x: 0, y: 0 }, guides: [] };

/** A new object with its middle close to a point. */
export function placeNear(
  template: ObjectTemplate,
  { x, y }: Point,
  { exact }: PointerInput,
  { snapping }: ToolContext,
): { readonly at: Point; readonly guides: readonly Guide[] } {
  // Text begins where the person points, and has no size yet.
  const isFree = exact || template.kind === 'text';
  const { by, guides } = isFree ? NO_SNAP : snapping.place(template, { x, y });
  return { at: { x: x + by.x, y: y + by.y }, guides };
}

export function hasMoved(from: PointerInput, to: PointerInput): boolean {
  return Math.hypot(to.at.x - from.at.x, to.at.y - from.at.y) > dragThreshold[from.device];
}
