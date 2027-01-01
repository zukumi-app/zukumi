import type { BoardObject, Handle, Id, Point, Rect, Side } from '@zukumi/model';
import type { ObjectTemplate } from '../contract.ts';
import { touches } from '../connectors/route.ts';
import { contains, encloses, intersects } from '../geometry.ts';
import { canConnect } from '../kinds/connecting.ts';
import { holdsAnything } from '../kinds/holding.ts';
import { cornerHeightsOf, cornerLimitsOf, reshapingOf } from '../kinds/reshaping.ts';
import { areLaterPartsHere, later } from '../later/index.ts';
import { SMALLEST_READABLE } from '../render/text-atlas.ts';
import { isFreeBeside } from '../scene/free-beside.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import type { ShownAssignees } from '../scene/texts.ts';
import {
  type Device,
  type FoundAssignees,
  type FoundCaption,
  type FoundCheck,
  type FoundGrip,
  type Grip,
  handleTolerance,
  isLineGrip,
  isLinePointGrip,
  type LineGrip,
  type ToolContext,
} from '../tools/tool.ts';
import type { Acting } from './acting.ts';
import { type ConnectionPoint, connectionPointsOf } from './connection-points.ts';
import { asksAssignee, givingOn } from './giving.ts';
import { unitOf } from './grouping.ts';
import { isLined } from './lined.ts';
import { CONNECTION_POINT_SIZE, gripsOf, type PlacedGrip, sharedGripsOf } from './marks.ts';
import type { NamedPeople } from './name-tag.ts';
import type { Plans } from './plans.ts';

const HANDLE_REACH = handleTolerance.mouse;
/** From this far away an object shows where connectors begin. */
const APPROACH = 34;
/** Milliseconds until a point that has just appeared takes a press, which was meant for something else. */
const POINT_DELAY = 150;
/** CSS pixels. */
const SMALLEST_CIRCLE = 12;
/** Board units around the circle of a person that belong to it, so that fingers can hit it. */
const AROUND_CIRCLE = 8;

const handleAngles: Readonly<Record<Handle, number>> = {
  right: 0,
  'bottom-right': 45,
  bottom: 90,
  'bottom-left': 135,
  left: 180,
  'top-left': 225,
  top: 270,
  'top-right': 315,
};
/** For every eighth of a turn, beginning on the right. The other half looks the same. */
const resizeCursors = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'] as const;

export function cursorFor(grip: Grip, entry: SceneObject | undefined): string {
  if (grip === 'turn') return 'grab';
  if (isLineGrip(grip)) return cursorForLine(grip, entry);
  if (grip === 'start' || grip === 'end' || isLinePointGrip(grip)) return 'move';
  const eighth = Math.round((handleAngles[grip] + (entry?.box.rotation ?? 0)) / 45);
  return resizeCursors[eighth % resizeCursors.length] ?? 'default';
}

function cursorForLine(grip: LineGrip, entry: SceneObject | undefined): string {
  const { axisOf, isOrderGrip } = later().lineGrips;
  if (isOrderGrip(grip)) return 'grab';
  return isLined(entry?.object) && axisOf(entry.object, grip) === 'x' ? 'ew-resize' : 'ns-resize';
}

/** Finds what lies at a place, and shows it with the cursor. */
export class Pointing {
  readonly #acting: Acting;
  readonly #plans: Plans;

  constructor(acting: Acting, plans: Plans) {
    this.#acting = acting;
    this.#plans = plans;
  }

  hover(at: Point | null, device: Device, time: number): void {
    const acting = this.#acting;
    const { viewport, scene, gestures } = acting;
    acting.hoverPoint = at;
    const isFree = at !== null && device !== 'touch' && !gestures.isActive;
    const place = isFree ? viewport.camera.toBoard(at) : null;
    acting.hovered = place === null ? null : (scene.objectAt(place, 0)?.object.id ?? null);
    this.#noticeTable(isFree ? at : null);
    const approached = place === null ? null : this.#connectableNear(place);
    if (approached !== acting.approached) acting.approachedAt = time;
    acting.approached = approached;
    this.showCursor();
    acting.board.changed();
  }

  #noticeTable(at: Point | null): void {
    const table = at === null ? null : this.#tableBelow(at, HANDLE_REACH);
    this.#acting.tableBelow = table?.object.id ?? null;
  }

  showCursor(): void {
    const { gestures, root, hand } = this.#acting;
    const { name } = gestures;
    // During these the cursor stays what it was when the gesture began.
    if (name === 'scale' || name === 'turn') return;
    this.#acting.lineBelow = null;
    if (name === 'move') {
      root.style.cursor = hand.held?.copies === true ? 'copy' : 'default';
      return;
    }
    root.style.cursor = name === 'pan' ? 'grabbing' : this.#cursorAtRest;
  }

  get #cursorAtRest(): string {
    const { handHeld, roomHeld, tool } = this.#acting;
    const { roomAxis } = this.#plans;
    if (roomAxis !== null) return roomAxis === 'x' ? 'ew-resize' : 'ns-resize';
    if (handHeld || tool === 'hand') return 'grab';
    if (roomHeld) return 'crosshair';
    if (tool !== 'select') return tool === 'text' ? 'text' : 'crosshair';
    return this.#cursorOfSelecting;
  }

  get #cursorOfSelecting(): string {
    const { picks, hovered, hoverPoint } = this.#acting;
    if (picks) return hovered === null ? 'default' : 'pointer';
    return hoverPoint === null ? 'default' : this.#cursorAt(hoverPoint);
  }

  #cursorAt(point: Point): string {
    const found = this.#gripAt(point, HANDLE_REACH);
    if (found !== null) return this.#cursorOver(found);
    if (this.#connectionPointAt(point, HANDLE_REACH) !== null) return 'crosshair';
    if (this.#checkAt(point) !== null) return 'pointer';
    if (this.assigneeBelow !== null) return asksAssignee(this.#acting) ? 'pointer' : 'grab';
    return this.#captionAt(point) === null ? 'default' : 'grab';
  }

  /** Where a line of a table would be dragged, that line shows it as well. */
  #cursorOver({ object, grip }: FoundGrip): string {
    const entry = this.#acting.scene.get(object ?? '');
    if (object !== null && isLineGrip(grip)) this.#acting.lineBelow = { object, grip };
    return cursorFor(grip, entry);
  }

  /** Everybody sees a connector, and with it what only this person may see at its end. */
  #mayConnect(object: BoardObject): boolean {
    return canConnect(object) && !this.#acting.areApart([object.id]);
  }

  #connectableNear(point: Point): Id | null {
    const { hovered, scene, open, viewport } = this.#acting;
    const below = hovered === null ? undefined : scene.get(hovered);
    if (below !== undefined && this.#mayConnect(below.object)) return below.object.id;
    const reach = APPROACH / viewport.camera.view.zoom;
    const near = open.layers.findLast(
      ({ object, rect }) =>
        canConnect(object) && !holdsAnything(object) && contains(rect, point, reach),
    );
    return near?.object.id ?? null;
  }

  /** All that take a press. */
  get connectionPoints(): readonly ConnectionPoint[] {
    return this.#allConnectionPoints.filter((point) => this.#isReachable(point));
  }

  /** Whoever selects means what lies at the place of a point, not the point. */
  #isReachable({ object, at }: ConnectionPoint, pressed: Point = at): boolean {
    const { tool, scene, viewport } = this.#acting;
    const entry = scene.get(object);
    if (tool !== 'select' || entry === undefined) return true;
    const reach = CONNECTION_POINT_SIZE / 2 / viewport.camera.view.zoom;
    return isFreeBeside(scene, entry, at, reach) && isFreeBeside(scene, entry, pressed, 0);
  }

  /** Beside the selected object, and the one the pointer comes close to. */
  get #allConnectionPoints(): readonly ConnectionPoint[] {
    if (!this.#showsConnectionPoints) return [];
    const { tool, onlySelected, approached, open, viewport } = this.#acting;
    const shown = new Set([tool === 'select' ? onlySelected : null, approached]);
    return [...shown].flatMap((id) => {
      const entry = id === null ? undefined : open.get(id);
      return entry === undefined ? [] : connectionPointsOf(entry, viewport.camera.view.zoom);
    });
  }

  get #showsConnectionPoints(): boolean {
    const { tool, isReadOnly, handHeld, roomHeld, picks, board } = this.#acting;
    if (tool !== 'select' && tool !== 'connector') return false;
    if (isReadOnly || handHeld || roomHeld || picks) return false;
    return board.writing === null && this.#plans.gesture === 'none';
  }

  #connectionPointAt(point: Point, tolerance: number): { object: Id; side: Side } | null {
    const { camera } = this.#acting.viewport;
    const found = this.#allConnectionPoints.find(({ at }) => {
      const place = camera.toScreen(at);
      return Math.hypot(place.x - point.x, place.y - point.y) <= tolerance;
    });
    if (found === undefined || !this.#isReachable(found, camera.toBoard(point))) return null;
    return { object: found.object, side: found.side };
  }

  /** Whoever has chosen the object or the tool for connectors expects the points. */
  #hasJustAppeared(object: Id): boolean {
    const { tool, selection, lastInput, approachedAt } = this.#acting;
    if (tool !== 'select' || selection.has(object)) return false;
    return (lastInput?.time ?? 0) - approachedAt < POINT_DELAY;
  }

  /** What a tool can ask about the board. */
  get context(): ToolContext {
    const { viewport, scene, selection, multiSelect, picks, penInUse } = this.#acting;
    const { camera } = viewport;
    return {
      zoom: camera.view.zoom,
      selection: selection.ids,
      readOnly: this.#acting.isReadOnly,
      multiSelect,
      picks,
      penInUse,
      asksAssignee: asksAssignee(this.#acting),
      ...givingOn(this.#acting),
      snapping: this.#acting.snapping,
      scalable: this.#acting.scalable,
      toBoard: (point) => camera.toBoard(point),
      unitOf: (id, selected) => unitOf(id, selected, scene),
      onSameLine: (id) => scene.onSameLine(id),
      isFixed: (id) => {
        const entry = scene.get(id);
        return entry !== undefined && scene.isAnchored(entry.object);
      },
      objectAt: (point, tolerance) => scene.objectAt(point, tolerance)?.object.id ?? null,
      noteFrom: (id) => this.noteFrom(id),
      gripAt: (point, tolerance) => this.#gripAt(point, tolerance),
      checkAt: (point) => this.#checkAt(point),
      captionAt: (point) => this.#captionAt(point),
      assigneeAt: (point) => this.#assigneeAt(point),
      connectionPointAt: (point, tolerance) => {
        const found = this.#connectionPointAt(point, tolerance);
        return found === null || this.#hasJustAppeared(found.object) ? null : found;
      },
      objectsIn: (area) => this.#objectsIn(area),
      reshapingOf: (id) => this.#reshapingOf(id),
      isCovered: (point) => this.#isCovered(point),
    };
  }

  #objectsIn(area: Rect): Id[] {
    const { scene } = this.#acting;
    return scene
      .within(area)
      .filter((entry) => isCaught(entry, area) && scene.closedStackOf(entry.object) === null)
      .map(({ object }) => object.id);
  }

  #reshapingOf(id: Id): ReturnType<ToolContext['reshapingOf']> {
    const entry = this.#acting.scene.get(id);
    if (entry === undefined) return null;
    const { limits, heights, widths } = reshapingOf(entry.object);
    const others = heights.length === 0 ? [] : this.#acting.snapping.heightsAround(entry);
    const allowed = others.filter(
      (height) => height >= limits.least.height && height <= limits.most.height,
    );
    const { object, box } = entry;
    const cornerLimits = cornerLimitsOf(object, box);
    const cornerHeights = cornerHeightsOf(object, box);
    return { box, limits, cornerLimits, cornerHeights, heights: [...heights, ...allowed], widths };
  }

  #isCovered(point: Point): boolean {
    const { camera, obstacles } = this.#acting.viewport;
    return (
      !contains({ x: 0, y: 0, ...camera.size }, point) ||
      obstacles.some((rect) => contains(rect, point))
    );
  }

  #checkAt(at: Point): FoundCheck | null {
    const { viewport, scene } = this.#acting;
    const { camera } = viewport;
    const point = camera.toBoard(at);
    const entry = this.#changeableAt(point, 'isTextFixed');
    if (entry === null) return null;
    const hit = scene.checkAt(entry, point, SMALLEST_READABLE / camera.view.zoom);
    return hit === null ? null : { object: entry.object.id, ...hit };
  }

  #captionAt(at: Point): FoundCaption | null {
    const { viewport, scene, selection } = this.#acting;
    const point = viewport.camera.toBoard(at);
    const entry = this.#changeableAt(point);
    if (entry?.object.kind !== 'connector') return null;
    // One below on the same line shows its captions as well, and the selected one is meant first.
    const line = scene.onSameLine(entry.object.id);
    const selected = line.filter((id) => selection.has(id));
    for (const id of new Set([...selected, ...line])) {
      const connector = scene.get(id);
      if (connector === undefined || scene.isFixed(connector.object)) continue;
      const field = scene.fieldAt(connector, point);
      if (field !== null) return { object: id, field };
    }
    return null;
  }

  #assigneeAt(at: Point): FoundAssignees | null {
    const entry = this.#changeableAt(this.#acting.viewport.camera.toBoard(at));
    const shown = entry === null ? null : this.#circleAt(entry, at);
    return entry === null || shown === null
      ? null
      : { object: entry.object.id, people: shown.people };
  }

  /** Nobody means a circle that is only a dot. */
  #circleAt(entry: SceneObject, at: Point): ShownAssignees | null {
    const { viewport, scene } = this.#acting;
    const { view } = viewport.camera;
    const { x, y } = viewport.camera.toBoard(at);
    const [nearest] = scene
      .assigneesOn(entry)
      .filter(({ radius }) => 2 * radius * view.zoom >= SMALLEST_CIRCLE)
      .map((shown) => ({ shown, away: Math.hypot(x - shown.center.x, y - shown.center.y) }))
      .filter(({ shown, away }) => away <= shown.radius + AROUND_CIRCLE)
      .toSorted((one, other) => one.away - other.away);
    return nearest?.shown ?? null;
  }

  #changeableAt(point: Point, hold: 'isFixed' | 'isTextFixed' = 'isFixed'): SceneObject | null {
    const { isReadOnly, scene } = this.#acting;
    const entry = isReadOnly ? null : (scene.objectAt(point, 0) ?? null);
    return entry === null || scene[hold](entry.object) ? null : entry;
  }

  /** The people in charge on whom the pointer rests, also if nobody may change them. */
  get circleBelow(): NamedPeople | null {
    const { tool, handHeld, roomHeld, picks, hoverPoint, scene, viewport } = this.#acting;
    if (tool !== 'select' && tool !== 'hand') return null;
    if (handHeld || roomHeld || picks || hoverPoint === null) return null;
    const entry = scene.objectAt(viewport.camera.toBoard(hoverPoint), 0);
    const shown = entry === null ? null : this.#circleAt(entry, hoverPoint);
    return entry === null || shown === null
      ? null
      : { object: entry.object.id, people: shown.people };
  }

  /** The object whose person in charge a press would change or pull off. */
  get assigneeBelow(): Id | null {
    const { tool, isReadOnly, scene } = this.#acting;
    const below = tool === 'select' && !isReadOnly ? this.circleBelow : null;
    const object = below === null ? undefined : scene.get(below.object)?.object;
    return object === undefined || scene.isFixed(object) ? null : object.id;
  }

  #gripAt(point: Point, tolerance: number): FoundGrip | null {
    const { viewport, resizable, scene } = this.#acting;
    const { camera } = viewport;
    const nearest = (grips: readonly PlacedGrip[]): PlacedGrip | null =>
      nearestTo(point, grips, { tolerance, onScreen: (at) => camera.toScreen(at) });
    const found = nearest(this.#grips);
    if (found !== null) {
      const object = resizable?.object.id ?? null;
      return this.#isPointCloser(camera.toBoard(point), found, object)
        ? null
        : { object, grip: found.grip };
    }
    const line = this.#lineAt(resizable, point, tolerance);
    const table = line === null ? this.#tableBelow(point, tolerance) : null;
    if (table === null || !isLined(table.object) || !areLaterPartsHere()) return line;
    const { gripsOfLines } = later().lineGrips;
    const grips = gripsOfLines(table.object, camera.view.zoom, scene.surroundingsOf(table));
    const taken = nearest(grips);
    if (taken !== null) return { object: table.object.id, grip: taken.grip };
    return this.#lineAt(table, point, tolerance);
  }

  /** A finger reaches the grip at a side and the connection point beside it at once. */
  #isPointCloser(pressed: Point, grip: PlacedGrip, object: Id | null): boolean {
    const wayTo = ({ x, y }: Point): number => Math.hypot(x - pressed.x, y - pressed.y);
    return this.#allConnectionPoints.some(
      (point) =>
        point.object === object &&
        wayTo(point.at) < wayTo(grip.at) &&
        this.#isReachable(point, pressed),
    );
  }

  #lineAt(entry: SceneObject | null, point: Point, tolerance: number): FoundGrip | null {
    if (entry === null || !isLined(entry.object) || !areLaterPartsHere()) return null;
    return later().lineGrips.lineGripAt(this.#acting, entry, point, tolerance);
  }

  /** Its rows and columns can be taken without selecting it first, except with a finger. */
  #tableBelow(point: Point, tolerance: number): SceneObject | null {
    const { tool, picks, multiSelect, selection, onlySelected, viewport } = this.#acting;
    if (tool !== 'select' || picks || multiSelect || tolerance > HANDLE_REACH) return null;
    const { camera } = viewport;
    const entry = this.#tableNear(camera.toBoard(point), tolerance / camera.view.zoom);
    if (entry === null) return null;
    // Several selected objects move together, wherever they are taken.
    return selection.has(entry.object.id) && onlySelected !== entry.object.id ? null : entry;
  }

  /** Grips reach a little beyond the table. Whatever else lies there comes first. */
  #tableNear(place: Point, reach: number): SceneObject | null {
    const { isReadOnly, scene } = this.#acting;
    if (isReadOnly) return null;
    const top = scene.objectAt(place, 0) ?? null;
    const isTable = ({ object }: SceneObject): boolean => object.kind === 'table';
    const isFree = top === null || holdsAnything(top.object);
    const near = isFree
      ? scene.layers.findLast((entry) => isTable(entry) && contains(entry.rect, place, reach))
      : top;
    return near === undefined || !isTable(near) || scene.isFixed(near.object) ? null : near;
  }

  get #grips(): readonly PlacedGrip[] {
    const { resizable, scalable, viewport, scene } = this.#acting;
    const { zoom } = viewport.camera.view;
    if (scalable !== null) return sharedGripsOf(scalable.rect, zoom);
    if (resizable === null) return [];
    const surroundings = scene.surroundingsOf(resizable);
    return gripsOf(resizable, { zoom, ...surroundings }, scene.lineGripsOf(resizable.object));
  }

  /** The pad under the pointer, if a drag would take a note off it. */
  get padBelow(): Id | null {
    const { hovered, tool, picks, selection, scene } = this.#acting;
    if (hovered === null || tool !== 'select' || picks) return null;
    const isMoved = selection.has(hovered) && scene.get(hovered)?.object.props.locked !== true;
    return isMoved || this.noteFrom(hovered) === null ? null : hovered;
  }

  /** The note a pad gives away, null if it gives none to this person right now. */
  noteFrom(id: Id): ObjectTemplate<'note'> | null {
    const { board, scene } = this.#acting;
    const { closedPads, readOnly, templates } = board.settings;
    const object = scene.get(id)?.object;
    if (object?.kind !== 'pad' || readOnly || closedPads?.has(id) === true) return null;
    const { format, scale, color } = object.props;
    return { ...templates.note, props: { ...templates.note.props, format, scale, color, pad: id } };
  }
}

/** Grips of small objects reach into each other. */
function nearestTo(
  point: Point,
  grips: readonly PlacedGrip[],
  { tolerance, onScreen }: { readonly tolerance: number; readonly onScreen: (at: Point) => Point },
): PlacedGrip | null {
  let nearest: PlacedGrip | null = null;
  let least = tolerance;
  for (const grip of grips) {
    const { x, y } = onScreen(grip.at);
    const distance = Math.max(Math.abs(x - point.x), Math.abs(y - point.y));
    if (distance > least || (distance === least && nearest !== null)) continue;
    nearest = grip;
    least = distance;
  }
  return nearest;
}

/** By a marquee. A frame or lanes count only as a whole, so that its content can be selected alone. */
function isCaught({ object, rect, way }: SceneObject, area: Rect): boolean {
  if (holdsAnything(object)) return encloses(area, rect);
  return object.kind === 'connector' ? touches(way, area) : intersects(rect, area);
}
