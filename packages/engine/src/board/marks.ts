import {
  isInTurnedRect,
  outerRectOf,
  turnPoint,
  type Handle,
  type Id,
  type Point,
  type PresentPerson,
  type Rect,
  type TurnedRect,
  mostLinePoints,
} from '@zukumi/model';
import type { Theme } from '../contract.ts';
import { CAPTION_GAP } from '../connectors/captions.ts';
import { centerOf, grow } from '../geometry.ts';
import { captionsOn, type PlacedCaption } from '../kinds/connector.ts';
import type { DrawGroup, DrawItem } from '../kinds/draw-item.ts';
import type { LineSurroundings, SizeOf, Way } from '../kinds/kind-view.ts';
import { later } from '../later/index.ts';
import { canTurn, handlesOf, placeOfHandle } from '../kinds/reshaping.ts';
import type { Mark } from '../render/encode.ts';
import type { LineGrips } from '../connectors/route-points.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import type { Guide } from '../snapping/snap.ts';
import {
  isLineGrip,
  isLinePointGrip,
  linePointOf,
  type ConnectorGrip,
  type Grip,
  type LineGrip,
} from '../tools/tool.ts';
import { isLined, type Lined } from './lined.ts';
import type { ConnectionPoint } from './connection-points.ts';

const LINE = 2;
const TARGET_LINE = 4;
/** What a connector gets wider by. Board units. */
const GLOW_LINE = 3;
const SELECTION_GAP = 2;
const FOCUS_GAP = 2;
const HANDLE_SIZE = 9;
const ROUND_GRIP_SIZE = 12;
const POINT_GRIP_SIZE = 9;
/** Small and pale, because it only offers something. */
const GAP_GRIP_SIZE = 8;
const GAP_OPACITY = 0.45;
/** Closer to each other than this, points leave no room to take hold of the line between them. */
const LEAST_GAP = 24;
const LABEL_DISTANCE = 8;
const SHARED_DISTANCE = 8;
export const CONNECTION_POINT_SIZE = 9;
const DOCK_SIZE = 13;
const CHOSEN_GRIP_SIZE = 14;
const GUIDE_WIDTH = 1;
const GUIDE_STOP = 4;
/** From the lower left corner outwards, where it is in the way of nothing else. */
const TURN_GRIP_DISTANCE = 16;
/** On shorter sides the handles of the corners need all the room. */
const SHORTEST_SIDE = 40;
/** On a narrower pad two fingertips would leave nothing to move it by. */
const NARROWEST_PAD = 88;
/** From the upper to the lower grips of a low text, so that the one in between can be hit too. */
const LEAST_GRIP_SPAN = 34;
/** The letters of a text reach its edges, so its grips lie on the line of the frame around it. */
const TEXT_GRIP_DISTANCE = 6;

export interface Marked {
  readonly selection: readonly SceneObject[];
  readonly focus: SceneObject | null;
  /** On which something is about to be dropped. */
  readonly target: SceneObject | null;
  /** The chosen place where the end of a connector is about to touch an object. */
  readonly dock: Point | null;
  readonly resizable: SceneObject | null;
  /** Where the resizable object can be led elsewhere if it is a connector. */
  readonly line: LineGrips | null;
  /** The end or the point of it that the keyboard moves. */
  readonly chosenGrip: ConnectorGrip | null;
  /** The text on it that the keyboard moves if it is a connector. */
  readonly chosenCaption: string | null;
  /** Around several objects that can be scaled together. */
  readonly scalable: Rect | null;
  readonly connectionPoints: readonly ConnectionPoint[];
  readonly people: readonly PresentPerson[];
  readonly theme: Theme;
  readonly zoom: number;
  /** Null for objects that are not lying on the board right now. */
  readonly entryOf: (id: Id) => SceneObject | null;
  /** How much room the texts of an object take, and from which side its columns run. */
  readonly surroundingsOf: (entry: SceneObject) => LineSurroundings;
}

/** Frames and handles around objects at rest. What comes later covers what lies below it. */
export function marksOf(marked: Marked): Mark[] {
  const { selection, focus, target, dock, scalable, connectionPoints, zoom } = marked;
  const own = new Set(selection.map(({ object }) => object.id));
  const others = selection.filter(({ object }) => object.id !== focus?.object.id);
  return [
    ...(target === null ? [] : [{ ...frame(target, 'selection', 0), width: TARGET_LINE }]),
    ...foreignMarks(marked, own),
    ...others.flatMap(selectionMarks),
    ...(focus === null ? [] : focusMarks(focus, own.has(focus.object.id))),
    ...(marked.resizable === null ? [] : resizableMarks(marked.resizable, marked)),
    ...(scalable === null
      ? []
      : [
          sharedFrame(scalable, zoom),
          ...sharedGripsOf(scalable, zoom).map(({ grip, at }) => gripMark(grip, at, 0)),
        ]),
    ...connectionPoints.map(({ at }): Mark => ({ ...dockMark(at), size: CONNECTION_POINT_SIZE })),
    ...(dock === null ? [] : [dockMark(dock)]),
  ];
}

/** Around what other people have selected or are writing in. */
function foreignMarks({ people, theme, entryOf }: Marked, own: ReadonlySet<Id>): Mark[] {
  // Some of the colours of people are too dark for a dark board on their own.
  const between = theme === 'dark' ? 'ink' : 'canvas';
  return people.flatMap(({ color, presence }) =>
    [...new Set([...presence.selection, ...(presence.writing === null ? [] : [presence.writing])])]
      .filter((id) => !own.has(id))
      .flatMap((id) => entryOf(id) ?? [])
      .map((entry) => ({ ...frame(entry, `person-${color}`, SELECTION_GAP), between })),
  );
}

/** Around the chosen text of a connector, and wherever the object can be taken. */
function resizableMarks(
  entry: SceneObject,
  { line, chosenGrip, chosenCaption, zoom, surroundingsOf }: Marked,
): Mark[] {
  const { object, box } = entry;
  const surroundings = surroundingsOf(entry);
  const captions = chosenCaption === null ? [] : captionsAt(entry, surroundings.sizeOf);
  return [
    ...captions.filter(({ field }) => field === chosenCaption).map(captionFrame),
    ...gripsOf(entry, { zoom, ...surroundings }, line).map(({ grip, at }) => {
      if (grip === chosenGrip) return { ...dockMark(at), size: CHOSEN_GRIP_SIZE };
      const mark = isLined(object) && isLineGrip(grip) ? orderMark(object, grip, at, zoom) : null;
      return mark ?? gripMark(grip, at, box.rotation);
    }),
  ];
}

/** What a line is taken by to put it elsewhere. Null for a grip that only changes its size. */
function orderMark(object: Lined, grip: LineGrip, at: Point, zoom: number): Mark | null {
  const { axisOf, isOrderGrip } = later().lineGrips;
  const { orderGripMark } = later().lineMarks;
  return isOrderGrip(grip) ? orderGripMark(at, axisOf(object, grip), zoom) : null;
}

/** The line and the tips of a connector that is about to take something in. */
export function glowOf(group: DrawGroup): Mark {
  const items = group.items.flatMap((item): DrawItem[] => {
    if (item.type !== 'path') return [];
    const { fill, stroke } = item;
    return [
      {
        ...item,
        fill: fill === null ? null : 'selection',
        stroke:
          stroke === null
            ? null
            : { ...stroke, color: 'selection', width: stroke.width + GLOW_LINE },
      },
    ];
  });
  return { type: 'drawing', group: { ...group, items } };
}

function dockMark(at: Point): Extract<Mark, { type: 'handle' }> {
  return { type: 'handle', at, size: DOCK_SIZE, isRound: true, turn: 0, fill: 'selection' };
}

type Frame = Extract<Mark, { type: 'frame' }>;

export function frame(
  { object, rect, extent, box }: SceneObject,
  color: Frame['color'],
  gap: number,
): Frame {
  // The line of a shape lies half outside of it.
  const rim =
    object.kind === 'shape' && object.props.stroke !== 'none' ? object.props.strokeWidth : 0;
  // A connector is not much more than a line with its tips, which the filled gap would cover.
  const isConnector = object.kind === 'connector';
  const inner = isConnector ? extent : box;
  const [width, height] = [inner.width + rim, inner.height + rim];
  const middle = centerOf(isConnector ? extent : rect);
  return {
    type: 'frame',
    rect: { x: middle.x - width / 2, y: middle.y - height / 2, width, height },
    turn: radiansOf(box.rotation),
    color,
    width: LINE,
    gap,
    between: 'canvas',
  };
}

/** Lines through equal places, and equal distances with a stop at both ends. */
export function guideMarks(guides: readonly Guide[], zoom: number): Mark[] {
  const stop = GUIDE_STOP / zoom;
  return guides.flatMap(({ type, axis, at, from, to }) => {
    // A line runs across its axis, a distance along it.
    if (type === 'line') return guideMark(axis, at, [from, to]);
    const across = axis === 'x' ? 'y' : 'x';
    return [
      guideMark(across, at, [from, to]),
      guideMark(axis, from, [at - stop, at + stop]),
      guideMark(axis, to, [at - stop, at + stop]),
    ];
  });
}

/** A line at a place on one axis. It has no rim, which would cut through texts below. */
export function guideMark(
  axis: 'x' | 'y',
  at: number,
  [from, to]: readonly [from: number, to: number],
  width = GUIDE_WIDTH,
): Mark {
  const rect =
    axis === 'x'
      ? { x: at, y: from, width: 0, height: to - from }
      : { x: from, y: at, width: to - from, height: 0 };
  return {
    type: 'frame',
    rect,
    turn: 0,
    color: 'selection',
    // The frame around nothing is drawn on both sides.
    width: width / 2,
    gap: 0,
    between: 'canvas',
  };
}

/** A frame around an object. A connector shows its ends instead, because its frame says nothing. */
export function selectionMarks(entry: SceneObject): Mark[] {
  if (entry.object.kind !== 'connector') return [frame(entry, 'selection', SELECTION_GAP)];
  return endsOf(entry).map(({ grip, at }) => gripMark(grip, at, 0));
}

/**
 * Two lines, because the focus has the same colour as the selection. Around a selected object they
 * make three. From the outside in, as every frame fills the gap up to its line.
 */
function focusMarks(entry: SceneObject, isSelected: boolean): Mark[] {
  const inner = isSelected ? SELECTION_GAP + LINE + FOCUS_GAP : FOCUS_GAP;
  return [
    frame(entry, 'focus', inner + LINE + FOCUS_GAP),
    frame(entry, 'focus', inner),
    ...(isSelected ? selectionMarks(entry) : []),
  ];
}

function gripMark(grip: Grip, at: Point, rotation: number): Mark {
  const turn = radiansOf(rotation);
  if (isLinePointGrip(grip)) {
    const mark = { type: 'handle', at, isRound: true, turn, fill: 'selection' } as const;
    return linePointOf(grip).isNew
      ? { ...mark, size: GAP_GRIP_SIZE, opacity: GAP_OPACITY }
      : { ...mark, size: POINT_GRIP_SIZE };
  }
  const isRound = grip === 'turn' || grip === 'start' || grip === 'end';
  const size = isRound ? ROUND_GRIP_SIZE : HANDLE_SIZE;
  return { type: 'handle', at, size, isRound, turn, fill: 'canvas' };
}

interface PlaceOnWay {
  readonly grip: ConnectorGrip;
  readonly at: Point;
}

function endsOf({ way }: SceneObject): PlaceOnWay[] {
  return [
    { grip: 'start', at: placeOf(way[0]) },
    { grip: 'end', at: placeOf(way.at(-1)) },
  ];
}

/** The points of a line, and what can become another one wherever there is room. */
function alongLine(
  { points, gaps }: LineGrips,
  ends: readonly PlaceOnWay[],
  zoom: number,
): PlaceOnWay[] {
  const [start, end] = ends.map(({ at }) => at);
  const isFree = (gap: Point, beside: Point | undefined): boolean =>
    beside === undefined || Math.hypot(gap.x - beside.x, gap.y - beside.y) * zoom >= LEAST_GAP;
  const offered = points.length < mostLinePoints ? gaps : [];
  return [
    ...points.map((at, index): PlaceOnWay => ({ grip: `point-${String(index)}`, at })),
    ...offered.flatMap((at, index): PlaceOnWay[] =>
      isFree(at, points[index - 1] ?? start) && isFree(at, points[index] ?? end)
        ? [{ grip: `gap-${String(index)}`, at }]
        : [],
    ),
  ];
}

/** Where a part of a way ends. */
export function placeOf(command: Way[number] | undefined): Point {
  const [x, y] = command?.slice(-2) ?? [];
  return { x: Number(x ?? 0), y: Number(y ?? 0) };
}

/** Below a text that stands there, so that it can still be read. */
function clearOfCaptions(captions: readonly PlacedCaption[], middle: Point, zoom: number): Point {
  const covering = captions.find(({ box }) => isInTurnedRect(box, middle));
  if (covering === undefined) return middle;
  const { y, height } = outerRectOf(covering.box);
  return { x: middle.x, y: y + height + LABEL_DISTANCE / zoom };
}

function captionsAt({ object, way }: SceneObject, sizeOf: SizeOf): PlacedCaption[] {
  return object.kind === 'connector' ? captionsOn(object, way, sizeOf) : [];
}

function captionFrame({ box }: PlacedCaption): Mark {
  return {
    type: 'frame',
    rect: grow(box, CAPTION_GAP),
    turn: radiansOf(box.rotation),
    color: 'selection',
    width: LINE,
    gap: 0,
    between: 'canvas',
  };
}

function radiansOf(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export interface PlacedGrip {
  readonly grip: Grip;
  readonly at: Point;
}

/** At the corners of the frame around several objects. */
export function sharedGripsOf(rect: Rect, zoom: number): PlacedGrip[] {
  const { x, y, width, height } = grow(rect, SHARED_DISTANCE / zoom);
  return [
    { grip: 'top-left', at: { x, y } },
    { grip: 'top-right', at: { x: x + width, y } },
    { grip: 'bottom-right', at: { x: x + width, y: y + height } },
    { grip: 'bottom-left', at: { x, y: y + height } },
  ];
}

/** Outside of the frames around the single objects. */
function sharedFrame(rect: Rect, zoom: number): Mark {
  return {
    type: 'frame',
    rect: grow(rect, SHARED_DISTANCE / zoom),
    turn: 0,
    color: 'selection',
    width: 1,
    gap: 0,
    between: 'canvas',
  };
}

/** Clear of the letters. The corners of a single line lie further apart than it is high. */
function besideText(box: TurnedRect, handle: Handle, zoom: number): Point {
  const at = placeOfHandle(box, handle);
  const aside = TEXT_GRIP_DISTANCE / zoom;
  const above = Math.max(aside, (LEAST_GRIP_SPAN / zoom - box.height) / 2);
  const vertical = handle.startsWith('top') ? -above : above;
  const way = {
    x: handle.includes('left') ? -aside : aside,
    y: handle.includes('-') ? vertical : 0,
  };
  const by = turnPoint(way, { x: 0, y: 0 }, box.rotation);
  return { x: at.x + by.x, y: at.y + by.y };
}

/** Where an object can be taken to change its size or angle. The zoom keeps distances on the screen. */
export function gripsOf(
  entry: SceneObject,
  { zoom, ...surroundings }: LineSurroundings & { readonly zoom: number },
  /** Where a connector can be led elsewhere, null if it cannot be. */
  line: LineGrips | null = null,
): PlacedGrip[] {
  const { object, box } = entry;
  if (object.kind === 'connector') {
    const captions = captionsAt(entry, surroundings.sizeOf);
    return [
      ...endsOf(entry),
      ...(line === null ? [] : alongLine(line, endsOf(entry), zoom)).map(({ grip, at }) => ({
        grip,
        at: clearOfCaptions(captions, at, zoom),
      })),
    ];
  }
  const lines = isLined(object) ? later().lineGrips.gripsOfLines(object, zoom, surroundings) : [];
  const handles = handlesOf(object);
  const hasCorners = handles.includes('top-left');
  const hasRoom = (handle: Handle): boolean => {
    if (object.kind === 'pad') return box.width * zoom >= NARROWEST_PAD;
    if (!hasCorners || handle.includes('-') || object.kind === 'text') return true;
    const side = handle === 'top' || handle === 'bottom' ? box.width : box.height;
    return side * zoom >= SHORTEST_SIDE;
  };
  const placeOfGrip = (handle: Handle): Point =>
    object.kind === 'text' ? besideText(box, handle, zoom) : placeOfHandle(box, handle);
  const places = handles
    .filter(hasRoom)
    .map((handle) => ({ grip: handle, at: placeOfGrip(handle) }));
  if (!canTurn(object)) return [...places, ...lines];
  const corner = placeOfGrip('bottom-left');
  const distance = (TURN_GRIP_DISTANCE * Math.SQRT1_2) / zoom;
  const outside = turnPoint(
    { x: corner.x - distance, y: corner.y + distance },
    corner,
    box.rotation,
  );
  return [...places, { grip: 'turn', at: outside }];
}
