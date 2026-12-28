import {
  isAssignable,
  type BoardObject,
  type Handle,
  type Id,
  type Point,
  type Rect,
  type Side,
} from '@zukumi/model';
import type { ObjectTemplate } from '../contract.ts';
import { touches } from '../connectors/route.ts';
import { contains, encloses, grow, intersects } from '../geometry.ts';
import { canConnect } from '../kinds/connecting.ts';
import { holdsAnything } from '../kinds/holding.ts';
import { reshapingOf } from '../kinds/reshaping.ts';
import { later } from '../later/index.ts';
import { SMALLEST_READABLE } from '../render/text-atlas.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import {
  type Device,
  type FoundCaption,
  type FoundCheck,
  type FoundGrip,
  type Grip,
  handleTolerance,
  isLineGrip,
  type LineGrip,
  type ToolContext,
} from '../tools/tool.ts';
import type { Acting } from './acting.ts';
import { unitOf } from './grouping.ts';
import { isLined } from './lined.ts';
import { type ConnectionPoint, connectionPointsOf } from './linking.ts';
import { gripsOf, type PlacedGrip, sharedGripsOf } from './marks.ts';
import type { Plans } from './plans.ts';

const HANDLE_REACH = handleTolerance.mouse;
/** From this far away an object shows where connectors begin. */
const APPROACH = 34;
/** Milliseconds until a point that has just appeared takes a press, which was meant for something else. */
const POINT_DELAY = 150;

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
  if (grip === 'start' || grip === 'end' || grip === 'middle') return 'move';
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
    const approached = place === null ? null : this.#connectableNear(place);
    if (approached !== acting.approached) acting.approachedAt = time;
    acting.approached = approached;
    this.showCursor();
    acting.board.changed();
  }

  showCursor(): void {
    const { gestures, root, hand } = this.#acting;
    const { name } = gestures;
    // During these the cursor stays what it was when the gesture began.
    if (name === 'scale' || name === 'turn') return;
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
    if (found !== null) return cursorFor(found.grip, this.#acting.scene.get(found.object ?? ''));
    if (this.#connectionPointAt(point, HANDLE_REACH) !== null) return 'crosshair';
    if (this.#checkAt(point) !== null) return 'pointer';
    if (this.assigneeBelow !== null) return this.#asksAssignee ? 'pointer' : 'grab';
    return this.#captionAt(point) === null ? 'default' : 'grab';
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
        canConnect(object) && !holdsAnything(object) && contains(grow(rect, reach), point),
    );
    return near?.object.id ?? null;
  }

  /** Beside the selected object, and the one the pointer comes close to. */
  get connectionPoints(): readonly ConnectionPoint[] {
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
    const found = this.connectionPoints.find(({ at }) => {
      const place = camera.toScreen(at);
      return Math.hypot(place.x - point.x, place.y - point.y) <= tolerance;
    });
    return found === undefined ? null : { object: found.object, side: found.side };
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
      asksAssignee: this.#asksAssignee,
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
    const { limits, heights } = reshapingOf(entry.object);
    const others = heights.length === 0 ? [] : this.#acting.snapping.heightsAround(entry);
    const allowed = others.filter(
      (height) => height >= limits.least.height && height <= limits.most.height,
    );
    return { box: entry.box, limits, heights: [...heights, ...allowed] };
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
    const entry = this.#changeableAt(point);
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

  #assigneeAt(at: Point): Id | null {
    const { viewport, scene } = this.#acting;
    const { camera } = viewport;
    const point = camera.toBoard(at);
    const entry = this.#changeableAt(point);
    if (entry === null) return null;
    const isNamed = scene.hasAssigneeAt(entry, point, SMALLEST_READABLE / camera.view.zoom);
    return isNamed ? entry.object.id : null;
  }

  #changeableAt(point: Point): SceneObject | null {
    const { isReadOnly, scene } = this.#acting;
    const entry = isReadOnly ? null : (scene.objectAt(point, 0) ?? null);
    return entry === null || scene.isFixed(entry.object) ? null : entry;
  }

  get #asksAssignee(): boolean {
    return this.#acting.board.settings.asksAssignee !== false;
  }

  /** Who is named below the pointer. */
  get assigneeBelow(): Id | null {
    const { tool, handHeld, roomHeld, picks, hoverPoint, scene } = this.#acting;
    const isSelecting = tool === 'select' && !handHeld && !roomHeld;
    if (!isSelecting || picks || hoverPoint === null) return null;
    const found = this.#assigneeAt(hoverPoint);
    const object = found === null ? undefined : scene.get(found)?.object;
    return object !== undefined && isAssignable(object) ? object.props.assignee : null;
  }

  #gripAt(point: Point, tolerance: number): FoundGrip | null {
    const { viewport, resizable, scene } = this.#acting;
    const { camera } = viewport;
    const found = this.#grips.find(({ at }) => {
      const place = camera.toScreen(at);
      return Math.max(Math.abs(place.x - point.x), Math.abs(place.y - point.y)) <= tolerance;
    });
    if (found !== undefined) return { object: resizable?.object.id ?? null, grip: found.grip };
    if (resizable === null || !isLined(resizable.object)) return null;
    const { object, box } = resizable;
    const reach = { reach: tolerance, zoom: camera.view.zoom, box };
    const sizeOf = scene.sizesOf(resizable);
    const line = later().lineGrips.lineEndAt(object, camera.toBoard(point), reach, sizeOf);
    return line === null ? null : { object: object.id, grip: line };
  }

  get #grips(): readonly PlacedGrip[] {
    const { resizable, scalable, viewport, scene } = this.#acting;
    const { zoom } = viewport.camera.view;
    if (scalable !== null) return sharedGripsOf(scalable.rect, zoom);
    if (resizable === null) return [];
    const sizeOf = scene.sizesOf(resizable);
    return gripsOf(resizable, { zoom, sizeOf }, scene.bendPointOf(resizable.object));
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

/** By a marquee. A frame or lanes count only as a whole, so that its content can be selected alone. */
function isCaught({ object, rect, way }: SceneObject, area: Rect): boolean {
  if (holdsAnything(object)) return encloses(area, rect);
  return object.kind === 'connector' ? touches(way, area) : intersects(rect, area);
}
