import {
  captionsOf,
  deleteOperations,
  isAssignable,
  limits,
  orderBetween,
  placeGap,
  placeOfCaption,
  withContent,
  type BoardObject,
  type ConnectorEnd,
  type DocumentView,
  type Handle,
  type Id,
  type ObjectKind,
  type ObjectOf,
  type Operation,
  type OwnText,
  type Point,
  type Rect,
  type RoomPlan,
  type Side,
} from '@zukumi/model';
import type {
  Command,
  EngineOptions,
  EngineSettings,
  GestureName,
  GridSession,
  Intent,
  ObjectTemplate,
  RoomSession,
  Tool,
  ToolKind,
} from '../contract.ts';
import { touches } from '../connectors/route.ts';
import {
  centerOf,
  clamp,
  contains,
  encloses,
  grow,
  intersects,
  moved,
  type Size,
} from '../geometry.ts';
import { canConnect } from '../kinds/connecting.ts';
import { holdsAnything } from '../kinds/holding.ts';
import { areLaterPartsHere, later } from '../later/index.ts';
import { mainFieldOf } from '../kinds/main-field.ts';
import { reshapingOf } from '../kinds/reshaping.ts';
import type { Mark } from '../render/encode.ts';
import { SMALLEST_READABLE } from '../render/text-atlas.ts';
import type { Scene, SceneObject } from '../scene/scene.ts';
import type { Guide } from '../snapping/snap.ts';
import { GestureRunner } from '../tools/gesture-runner.ts';
import { connecting } from '../tools/connect.ts';
import { hand as handTool } from '../tools/navigate.ts';
import { comment as commentTool } from '../tools/comment.ts';
import { laser as laserTool } from '../tools/laser.ts';
import { room as roomTool } from '../tools/room.ts';
import { drawStroke } from '../tools/draw.ts';
import { erase as eraser } from '../tools/erase.ts';
import { carryNew, place } from '../tools/place.ts';
import { select as selectTool } from '../tools/select.ts';
import {
  type Begin,
  type ConnectorEndGrip,
  type ConnectorStart,
  type Device,
  type Effect,
  type FoundCaption,
  type FoundCheck,
  type FoundGrip,
  type Grip,
  handleTolerance,
  isLineGrip,
  type LineGrip,
  type PointerInput,
  type Scalable,
  type ToolContext,
} from '../tools/tool.ts';
import type { ChosenCaption } from './captions.ts';
import type { ChosenEnd } from './connector-ends.ts';
import {
  createObject,
  layDownOperations,
  moveOperations,
  placeAround,
  rounded,
  startingSmall,
  startSizeOf,
  topOrder,
} from './commands.ts';
import { createdInHolder, landingsOf, withPlacesInHolders, withPlacesOutside } from './dropping.ts';
import type { EditCommand } from './editing.ts';
import { Erasing } from './erasing.ts';
import { openLevels, unitOf } from './grouping.ts';
import type { GridChoice } from './grid-choice.ts';
import type { Hand } from './hand.ts';
import { isLined } from './lined.ts';
import {
  type ConnectionPoint,
  connectionPointsOf,
  connectorBetween,
  type ConnectorTemplate,
  endAt,
  endBelow,
  endFrom,
} from './linking.ts';
import type { LaterPart } from './later-part.ts';
import type { LaterWork } from './load-later-work.ts';
import { gripsOf, guideMark, type PlacedGrip, sharedGripsOf } from './marks.ts';
import { listenToPointers } from './pointer-events.ts';
import type { Previews } from './previews.ts';
import { axisAt, lineMark, Room } from './room.ts';
import { withHolders } from './saving.ts';
import { connectorBelow, isStep } from './splitting.ts';
import type { Selection } from './selection.ts';
import { SelectionSummary } from './selection-summary.ts';
import { type Apart, openDocument, OpenScene, type SceneView } from '../scene/open-scene.ts';
import { Neighbourhood } from './snapping.ts';
import { uncovered } from './uncovered.ts';
import type { Viewport } from './viewport.ts';

/** CSS pixels the view moves for a command that moves by one unit. */
const VIEW_STEP = 40;
const EDGE = 34;
const FASTEST_EDGE_PAN = 0.9;
const HANDLE_REACH = handleTolerance.mouse;
/** From this far away an object shows where connectors begin. */
const APPROACH = 34;
/** Milliseconds until a point that has just appeared takes a press, which was meant for something else. */
const POINT_DELAY = 150;
/** Stronger than a guide, because it says what happens next. */
const LANDING_LINE = 3;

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

function cursorFor(grip: Grip, entry: SceneObject | undefined): string {
  if (grip === 'turn') return 'grab';
  if (isLineGrip(grip)) {
    const { axisOf, isOrderGrip } = later().lineGrips;
    if (isOrderGrip(grip)) return 'grab';
    return isLined(entry?.object) && axisOf(entry.object, grip) === 'x' ? 'ew-resize' : 'ns-resize';
  }
  if (grip === 'start' || grip === 'end' || grip === 'middle') return 'move';
  const eighth = Math.round((handleAngles[grip] + (entry?.box.rotation ?? 0)) / 45);
  return resizeCursors[eighth % resizeCursors.length] ?? 'default';
}

const ORIGIN: Point = { x: 0, y: 0 };

/** What a click would create, where, and what it lines up with there. */
export interface Waiting {
  readonly template: ObjectTemplate;
  readonly at: Point;
  readonly guides: readonly Guide[];
}

/** What a person acts on. */
export interface Things {
  readonly scene: Scene;
  readonly viewport: Viewport;
  readonly selection: Selection;
  readonly hand: Hand;
  readonly previews: Previews;
  readonly laterWork: LaterPart<LaterWork>;
}

/** What acting needs to know from, and to tell, the rest of the board. */
export interface Surroundings {
  readonly settings: EngineSettings;
  readonly document: DocumentView;
  /** The object a writing field is open for. */
  readonly writing: Id | null;
  readonly draft: Id | null;
  /** CSS pixels. */
  readonly selectionBounds: Rect | null;
  setDraft(object: BoardObject): void;
  freePlace(size: Size, kind?: ObjectKind): Point;
  reveal(object: Id): void;
  showFocus(): void;
  changed(): void;
  /** The person draws there with the laser pointer. */
  point(places: readonly Point[]): void;
  /** The selection may be another one. A key or a click can follow before the next picture and has to find what it is for. */
  settled(): void;
}

/** Turns input and commands into changes of view and selection, and into intents for the document. */
export class Interaction {
  tool: Tool = 'select';
  toolKept = false;
  /** The object under the pointer. */
  hovered: Id | null = null;
  /** The object the pointer is at or close to, if connectors can begin there. */
  #approached: Id | null = null;
  /** Since when its points have been where they are. */
  #approachedAt = 0;
  #connection: { readonly template: ConnectorTemplate; readonly from: Id | null } | null = null;
  /** The end of a connector as a person leads it right now. */
  #led: ConnectorEnd | null = null;
  /** What of a connector the keyboard moves. */
  #chosenPart: ChosenEnd | ChosenCaption | null = null;
  /** CSS pixels, null if the pointer is somewhere else. */
  hoverPoint: Point | null = null;
  marquee: Rect | null = null;
  readonly selected: SelectionSummary;
  #isSnappingOff = false;
  /** Lines that show why something has snapped. */
  #guides: readonly Guide[] = [];
  readonly #root: HTMLElement;
  readonly #options: Pick<EngineOptions, 'newId' | 'onIntent'>;
  readonly #board: Surroundings;
  readonly #scene: Scene;
  /** Without what only this person sees. */
  readonly #open: OpenScene;
  readonly #viewport: Viewport;
  readonly #selection: Selection;
  readonly #hand: Hand;
  readonly #previews: Previews;
  readonly #snapping: Neighbourhood;
  readonly #laterWork: LaterPart<LaterWork>;
  readonly #erasing: Erasing;
  readonly #room: Room;
  #grid: GridChoice | null = null;
  readonly #gestures = new GestureRunner();
  #multiSelect = false;
  #picks = false;
  #handHeld = false;
  #roomHeld = false;
  #penInUse = false;
  #lastInput: PointerInput | null = null;

  constructor(
    root: HTMLElement,
    options: Pick<EngineOptions, 'newId' | 'onIntent'>,
    things: Things,
    board: Surroundings,
  ) {
    this.#root = root;
    this.#options = options;
    this.#board = board;
    this.#scene = things.scene;
    this.#viewport = things.viewport;
    this.#selection = things.selection;
    this.#hand = things.hand;
    this.selected = new SelectionSummary(things.scene, things.selection);
    this.#previews = things.previews;
    this.#laterWork = things.laterWork;
    this.#erasing = new Erasing(things.scene);
    this.#room = new Room(things.scene, things.hand);
    this.#open = new OpenScene(things.scene, () => this.#apart);
    const { viewport, hand, previews } = things;
    const sceneFor = (ids: readonly Id[], kind?: ObjectKind): SceneView =>
      this.#sceneFor(ids, kind);
    this.#snapping = new Neighbourhood({ sceneFor, viewport, hand, previews }, board);
  }

  get #apart(): Apart | null {
    return this.#board.settings.apart ?? null;
  }

  /** Whether only this person sees a new note. */
  get #hidesNotes(): boolean {
    return this.#apart?.takesNotes === true;
  }

  #areApart(ids: readonly Id[]): boolean {
    const apart = this.#apart;
    return apart !== null && ids.length > 0 && ids.every((id) => apart.has(id));
  }

  /** What a change of the objects, or a new one of the kind, may depend on. */
  #sceneFor(ids: readonly Id[], kind?: ObjectKind): SceneView {
    const isOwn = kind === 'note' && this.#hidesNotes;
    return isOwn || this.#areApart(ids) ? this.#scene : this.#open;
  }

  /** For changes whose size follows from everything that is there. */
  get #openDocument(): DocumentView {
    return openDocument(this.#board.document, this.#apart);
  }

  get gesture(): GestureName {
    const { name } = this.#gestures;
    if (name !== 'none') return name;
    if (this.#grid !== null) return 'grid';
    return this.#room.plan === null ? 'none' : 'room';
  }

  get isActive(): boolean {
    return this.#gestures.isActive;
  }

  /** Whether the gesture may go on just because time passes. */
  get isWaiting(): boolean {
    return this.#gestures.isWaiting;
  }

  wait(now: number): void {
    this.#perform(this.#gestures.wait(now, this.#context));
  }

  forgetMissing(): void {
    if (this.hovered !== null && this.#rectOf(this.hovered) === null) this.hovered = null;
    if (this.#grid?.isIn(this.#board.document) === false) this.#giveUpPlan();
  }

  /** For the page, which has to know at once whether the next key belongs to a text. */
  select(ids: readonly Id[]): void {
    this.#selection.set(ids, 'program');
    this.#board.settled();
  }

  setTool(tool: Tool, keep: boolean): void {
    this.abort();
    this.#giveUpPlan();
    this.tool = tool;
    this.toolKept = keep;
    this.#board.settled();
  }

  beginPlacing(template: ObjectTemplate, pointer: number): void {
    if (this.#board.settings.readOnly) return;
    this.#root.setPointerCapture(pointer);
    this.#stopWriting();
    const gesture = carryNew(startingSmall(template), pointer);
    this.#perform(this.#gestures.adopt(gesture, this.#context));
  }

  /** Follows the pointers until the signal ends it. */
  listen(host: HTMLElement, signal: AbortSignal): void {
    const stop = listenToPointers(host, this.#root, {
      settings: () => this.#board.settings,
      pointer: (input) => {
        this.#onPointer(input);
      },
      lose: (pointer) => {
        this.#perform(this.#gestures.lose(pointer, this.#context));
        this.#afterInput();
      },
      hover: (at, device, exact, time) => {
        this.#isSnappingOff = exact;
        this.#onHover(at, device, time);
      },
      scroll: (by) => {
        this.#approachedAt = performance.now();
        this.#viewport.camera.pan(by);
        this.#board.changed();
      },
      zoom: (factor, anchor) => {
        this.#approachedAt = performance.now();
        this.#viewport.camera.zoom(factor, anchor);
        this.#board.changed();
      },
      menu: (at, object) => {
        this.abort();
        const { ids } = this.#selection;
        const meant = object ?? (at === null && ids.length === 0 ? this.#selection.focus : null);
        if (meant !== null && !this.#selection.has(meant)) {
          this.#selection.set(unitOf(meant, new Set(ids), this.#scene), 'keyboard');
        }
        this.#openMenu(at);
      },
    });
    signal.addEventListener('abort', stop);
  }

  #onPointer(input: PointerInput): void {
    if (input.type === 'down') {
      this.#selection.isFocusShown = false;
      if (input.device === 'pen') this.#penInUse = true;
      this.#stopWriting();
      // Moving the view is still possible while somebody chooses.
      if (input.button === 0) this.#giveUpPlan();
      this.#chosenPart = null;
    }
    this.#lastInput = input;
    this.#perform(this.#gestures.handle(input, this.#begin, this.#context));
    this.#afterInput();
    if (input.type === 'up') this.#board.settled();
  }

  #onHover(at: Point | null, device: Device, time: number): void {
    this.hoverPoint = at;
    const isFree = at !== null && device !== 'touch' && !this.#gestures.isActive;
    const board = isFree ? this.#viewport.camera.toBoard(at) : null;
    this.hovered = board === null ? null : (this.#scene.objectAt(board, 0)?.object.id ?? null);
    const approached = board === null ? null : this.#connectableNear(board);
    if (approached !== this.#approached) this.#approachedAt = time;
    this.#approached = approached;
    this.#showCursor();
    this.#board.changed();
  }

  #afterInput(): void {
    this.#viewport.camera.isHeld = this.#gestures.name === 'pan';
    this.#showCursor();
    this.#board.changed();
  }

  /** Ends a gesture without a trace. */
  abort(): void {
    this.#perform(this.#gestures.abort(this.#context));
    this.#afterInput();
  }

  /** Whether the next press makes room, whatever the tool while the key for it is held. */
  get #makesRoom(): boolean {
    const isWanted = this.tool === 'room' || this.#roomHeld;
    return isWanted && !this.#handHeld && !this.#board.settings.readOnly;
  }

  get #begin(): Begin {
    if (this.#handHeld || this.tool === 'hand') return handTool;
    if (this.#makesRoom) return roomTool;
    if (this.tool === 'comment') return commentTool;
    if (this.tool === 'laser') return laserTool;
    if (this.tool === 'eraser' && !this.#board.settings.readOnly) return eraser;
    const template = this.#template;
    if (template?.kind === 'stroke') return drawStroke(template);
    return template === null ? selectTool : place(startingSmall(template));
  }

  /** What the chosen tool creates, null if it creates nothing. */
  get #template(): ObjectTemplate | null {
    const { templates, readOnly } = this.#board.settings;
    const { tool } = this;
    return readOnly || !creates(tool) ? null : templates[tool];
  }

  /** What a click would create, around the pointer. An empty text would show nothing. */
  get waiting(): Waiting | null {
    const template = this.#template;
    const isWaiting = !this.#handHeld && !this.#roomHeld && !this.#gestures.isActive;
    if (template === null || !isWaiting) return null;
    // Neither shows anything before the first move.
    if (template.kind === 'text' || template.kind === 'stroke') return null;
    if (this.hoverPoint === null) return null;
    const point = this.#viewport.camera.toBoard(this.hoverPoint);
    // Its connection points already show where the connector would begin.
    if (template.kind === 'connector' && this.#approached !== null) return null;
    if (template.kind === 'connector' || this.#isSnappingOff) {
      return { template, at: point, guides: [] };
    }
    const { by, guides } = this.#snapping.place(template, point);
    return { template, at: { x: point.x + by.x, y: point.y + by.y }, guides };
  }

  /** Lines in the columns of a kanban where the cards in the hand would come to lie. */
  get landingMarks(): Mark[] {
    const { held } = this.#hand;
    if (held === null || held.copies || held.isPushed) return [];
    return landingsOf(held.objects, this.carriedBy, this.#open).map(({ at, from, to }) =>
      guideMark('y', at, from, to, LANDING_LINE),
    );
  }

  /** The connector that would take in what the person holds, or is about to place. */
  get splitting(): Id | null {
    const { held } = this.#hand;
    if (held === null) {
      const { waiting } = this;
      if (waiting === null || this.#isSnappingOff) return null;
      return this.#splitBy(waiting.template, waiting.at);
    }
    const [only, second] = held.objects;
    // A connector would show others where a note is that only this person sees.
    const entry = only === undefined || second !== undefined ? undefined : this.#open.get(only);
    if (entry === undefined || held.copies || held.isPushed || this.#keepsApart) return null;
    const { object, rect } = entry;
    // Dragged into place, a new note is as hidden as one placed with a click.
    if (object.kind === 'note' && only === this.#previews.offered && this.#hidesNotes) return null;
    // What has connectors already is a step elsewhere.
    if (!isStep(object.kind) || this.#open.connectorsAt(held.objects).length > 0) return null;
    const { x, y } = centerOf(rect);
    const by = this.carriedBy;
    return connectorBelow(this.#open, { x: x + by.x, y: y + by.y }, rect);
  }

  #splitBy(template: ObjectTemplate, middle: Point): Id | null {
    if (!isStep(template.kind) || (template.kind === 'note' && this.#hidesNotes)) return null;
    return connectorBelow(this.#open, middle, startSizeOf(template));
  }

  /** Without snapping, things are also laid down without any effect on others. */
  get #keepsApart(): boolean {
    return this.#lastInput?.exact === true;
  }

  /** Saves an object at its place, in a connector if one is to take it in. */
  #commitStep(
    connector: Id | null,
    { object, rect }: { readonly object: Id; readonly rect: Rect },
    operations: readonly Operation[],
    select: readonly Id[],
  ): void {
    const way = connector === null ? undefined : this.#open.get(connector)?.way;
    if (connector === null || way === undefined) {
      this.#commit(operations, select);
      return;
    }
    const middle = centerOf(rect);
    this.#withLaterWork(({ cutBy, splitOperations }) => {
      const step = { object, middle, cut: cutBy(way, middle, rect) };
      const newId = (): Id => this.#options.newId();
      const split = splitOperations(this.#open, connector, step, newId);
      this.#commit([...operations, ...split.operations], select, split.texts);
    });
  }

  #withLaterWork(act: (work: LaterWork) => void): void {
    this.#laterWork.use((work) => {
      act(work);
      this.#board.changed();
    });
  }

  get guides(): readonly Guide[] {
    return this.#guides;
  }

  #showCursor(): void {
    const { name } = this.#gestures;
    // During these the cursor stays what it was when the gesture began.
    if (name === 'scale' || name === 'turn') return;
    if (name === 'move') {
      this.#root.style.cursor = this.#hand.held?.copies === true ? 'copy' : 'default';
      return;
    }
    this.#root.style.cursor = this.#cursorFor(name === 'pan');
  }

  #cursorFor(isPanning: boolean): string {
    if (isPanning) return 'grabbing';
    const { plan } = this.#room;
    if (plan !== null) return plan.axis === 'x' ? 'ew-resize' : 'ns-resize';
    if (this.#handHeld || this.tool === 'hand') return 'grab';
    if (this.#roomHeld) return 'crosshair';
    if (this.tool !== 'select') return this.tool === 'text' ? 'text' : 'crosshair';
    if (this.#picks) return this.hovered === null ? 'default' : 'pointer';
    const found = this.hoverPoint === null ? null : this.#gripAt(this.hoverPoint, HANDLE_REACH);
    if (found !== null) {
      return cursorFor(found.grip, this.#scene.get(found.object ?? ''));
    }
    if (this.hoverPoint === null) return 'default';
    if (this.#connectionPointAt(this.hoverPoint, HANDLE_REACH) !== null) return 'crosshair';
    if (this.#checkAt(this.hoverPoint) !== null) return 'pointer';
    if (this.isOverAssignee) return this.#asksAssignee ? 'pointer' : 'grab';
    return this.#captionAt(this.hoverPoint) === null ? 'default' : 'grab';
  }

  /** Everybody sees a connector, and with it what only this person may see at its end. */
  #mayConnect(object: BoardObject): boolean {
    return canConnect(object) && !this.#areApart([object.id]);
  }

  #connectableNear(point: Point): Id | null {
    const below = this.hovered === null ? undefined : this.#scene.get(this.hovered);
    if (below !== undefined && this.#mayConnect(below.object)) return below.object.id;
    const reach = APPROACH / this.#viewport.camera.view.zoom;
    const near = this.#open.layers.findLast(
      ({ object, rect }) =>
        canConnect(object) && !holdsAnything(object) && contains(grow(rect, reach), point),
    );
    return near?.object.id ?? null;
  }

  /** Beside the selected object, and the one the pointer comes close to. */
  get connectionPoints(): readonly ConnectionPoint[] {
    const isSelecting = this.tool === 'select';
    const isPossible =
      (isSelecting || this.tool === 'connector') &&
      !this.#board.settings.readOnly &&
      !this.#handHeld &&
      !this.#roomHeld &&
      !this.#picks &&
      this.#board.writing === null &&
      this.gesture === 'none';
    if (!isPossible) return [];
    const [only, second] = this.#selection.ids;
    const selected = isSelecting && second === undefined ? only : undefined;
    const shown = new Set([selected, this.#approached]);
    return [...shown].flatMap((id) => {
      const entry = id === undefined || id === null ? undefined : this.#open.get(id);
      return entry === undefined ? [] : connectionPointsOf(entry, this.#viewport.camera.view.zoom);
    });
  }

  #connectionPointAt(point: Point, tolerance: number): { object: Id; side: Side } | null {
    const found = this.connectionPoints.find(({ at }) => {
      const place = this.#viewport.camera.toScreen(at);
      return Math.hypot(place.x - point.x, place.y - point.y) <= tolerance;
    });
    return found === undefined ? null : { object: found.object, side: found.side };
  }

  /** Whoever has chosen the object or the tool for connectors expects the points. */
  #hasJustAppeared(object: Id): boolean {
    if (this.tool !== 'select' || this.#selection.has(object)) return false;
    return (this.#lastInput?.time ?? 0) - this.#approachedAt < POINT_DELAY;
  }

  get #context(): ToolContext {
    const { camera, obstacles } = this.#viewport;
    return {
      zoom: camera.view.zoom,
      selection: this.#selection.ids,
      readOnly: this.#board.settings.readOnly,
      multiSelect: this.#multiSelect,
      picks: this.#picks,
      asksAssignee: this.#asksAssignee,
      penInUse: this.#penInUse,
      snapping: this.#snapping,
      toBoard: (point) => camera.toBoard(point),
      unitOf: (id, selected) => unitOf(id, selected, this.#scene),
      onSameLine: (id) => this.#scene.onSameLine(id),
      isFixed: (id) => {
        const entry = this.#scene.get(id);
        return entry !== undefined && this.#scene.isAnchored(entry.object);
      },
      objectAt: (point, tolerance) => this.#scene.objectAt(point, tolerance)?.object.id ?? null,
      noteFrom: (id) => this.#noteFrom(id),
      gripAt: (point, tolerance) => this.#gripAt(point, tolerance),
      checkAt: (point) => this.#checkAt(point),
      captionAt: (point) => this.#captionAt(point),
      assigneeAt: (point) => this.#assigneeAt(point),
      scalable: this.scalable,
      connectionPointAt: (point, tolerance) => {
        const found = this.#connectionPointAt(point, tolerance);
        return found === null || this.#hasJustAppeared(found.object) ? null : found;
      },
      objectsIn: (area) =>
        this.#scene
          .within(area)
          .filter(
            (entry) => isCaught(entry, area) && this.#scene.closedStackOf(entry.object) === null,
          )
          .map(({ object }) => object.id),
      reshapingOf: (id) => {
        const entry = this.#scene.get(id);
        if (entry === undefined) return null;
        const { limits, heights } = reshapingOf(entry.object);
        const others = heights.length === 0 ? [] : this.#snapping.heightsAround(entry);
        const allowed = others.filter(
          (height) => height >= limits.least.height && height <= limits.most.height,
        );
        return { box: entry.box, limits, heights: [...heights, ...allowed] };
      },
      isCovered: (point) =>
        !contains({ x: 0, y: 0, ...camera.size }, point) ||
        obstacles.some((rect) => contains(rect, point)),
    };
  }

  #checkAt(at: Point): FoundCheck | null {
    const { camera } = this.#viewport;
    const point = camera.toBoard(at);
    const entry = this.#changeableAt(point);
    if (entry === null) return null;
    const hit = this.#scene.checkAt(entry, point, SMALLEST_READABLE / camera.view.zoom);
    return hit === null ? null : { object: entry.object.id, ...hit };
  }

  #captionAt(at: Point): FoundCaption | null {
    const point = this.#viewport.camera.toBoard(at);
    const entry = this.#changeableAt(point);
    if (entry?.object.kind !== 'connector') return null;
    // One below on the same line shows its captions as well, and the selected one is meant first.
    const line = this.#scene.onSameLine(entry.object.id);
    const selected = line.filter((id) => this.#selection.has(id));
    for (const id of new Set([...selected, ...line])) {
      const connector = this.#scene.get(id);
      if (connector === undefined || this.#scene.isFixed(connector.object)) continue;
      const field = this.#scene.fieldAt(connector, point);
      if (field !== null) return { object: id, field };
    }
    return null;
  }

  #assigneeAt(at: Point): Id | null {
    const { camera } = this.#viewport;
    const point = camera.toBoard(at);
    const entry = this.#changeableAt(point);
    if (entry === null) return null;
    const isNamed = this.#scene.hasAssigneeAt(entry, point, SMALLEST_READABLE / camera.view.zoom);
    return isNamed ? entry.object.id : null;
  }

  #changeableAt(point: Point): SceneObject | null {
    const entry = this.#board.settings.readOnly ? null : this.#scene.objectAt(point, 0);
    return !entry || this.#scene.isFixed(entry.object) ? null : entry;
  }

  get #asksAssignee(): boolean {
    return this.#board.settings.asksAssignee !== false;
  }

  /** Whether the name of a person lies below the pointer, to be clicked or pulled off. */
  get isOverAssignee(): boolean {
    return this.assigneeBelow !== null;
  }

  /** Who is named below the pointer. */
  get assigneeBelow(): Id | null {
    const isSelecting = this.tool === 'select' && !this.#handHeld && !this.#roomHeld;
    if (!isSelecting || this.#picks || this.hoverPoint === null) return null;
    const found = this.#assigneeAt(this.hoverPoint);
    const object = found === null ? undefined : this.#scene.get(found)?.object;
    return object !== undefined && isAssignable(object) ? object.props.assignee : null;
  }

  #gripAt(point: Point, tolerance: number): FoundGrip | null {
    const { camera } = this.#viewport;
    const found = this.#grips.find(({ at }) => {
      const place = camera.toScreen(at);
      return Math.max(Math.abs(place.x - point.x), Math.abs(place.y - point.y)) <= tolerance;
    });
    const { resizable } = this;
    if (found !== undefined) return { object: resizable?.object.id ?? null, grip: found.grip };
    if (resizable === null || !isLined(resizable.object)) return null;
    const { object, box } = resizable;
    const reach = { reach: tolerance, zoom: camera.view.zoom };
    const sizeOf = this.#scene.sizesOf(resizable);
    const line = later().lineGrips.lineEndAt(object, camera.toBoard(point), reach, sizeOf, box);
    return line === null ? null : { object: object.id, grip: line };
  }

  get #grips(): readonly PlacedGrip[] {
    const { resizable, scalable } = this;
    const { zoom } = this.#viewport.camera.view;
    if (scalable !== null) return sharedGripsOf(scalable.rect, zoom);
    if (resizable === null) return [];
    const sizeOf = this.#scene.sizesOf(resizable);
    return gripsOf(resizable, { zoom, sizeOf }, this.#scene.bendPointOf(resizable.object));
  }

  get #mayReshape(): boolean {
    return this.tool === 'select' && !this.#board.settings.readOnly && this.#board.writing === null;
  }

  /** What the person means: below the pointer or in focus, and an object that is selected alone. */
  get pointedAt(): readonly Id[] {
    const { ids, shownFocus } = this.#selection;
    const pointed = this.hovered ?? shownFocus;
    return [...(pointed === null ? [] : [pointed]), ...(ids.length === 1 ? ids : [])];
  }

  /** The one selected object that can be resized right now. */
  get resizable(): SceneObject | null {
    const [only, second] = this.#selection.ids;
    const isPossible = second === undefined && this.#mayReshape;
    const entry = isPossible && only !== undefined ? this.#scene.get(only) : undefined;
    return entry === undefined || this.#scene.isFixed(entry.object) ? null : entry;
  }

  /** Several selected objects that can be made larger or smaller together right now. */
  get scalable(): Scalable | null {
    return this.#mayReshape ? this.selected.scalable : null;
  }

  // Effects of gestures

  #perform(effects: readonly Effect[]): void {
    for (const effect of effects) {
      if ('guides' in effect) this.#guides = effect.guides;
      this.#apply(effect);
    }
    if (!this.#gestures.isActive) this.#guides = [];
  }

  #apply(effect: Effect): void {
    const { camera } = this.#viewport;
    switch (effect.type) {
      case 'pan':
        camera.pan(effect.by);
        return;
      case 'zoom':
        camera.zoom(effect.factor, effect.anchor);
        return;
      case 'select':
        this.#selection.set(effect.objects, 'pointer');
        return;
      case 'write':
        this.#write(effect.object, effect.at);
        return;
      case 'menu':
        this.#openMenu(effect.at);
        return;
      case 'comment':
        this.#emit({ type: 'comment', at: effect.at, object: effect.object });
        if (!this.toolKept) this.tool = 'select';
        return;
      case 'point':
        // A finger hovers nowhere before it moves.
        this.hoverPoint = this.#lastInput?.at ?? null;
        this.#board.point(effect.places);
        return;
      case 'marquee':
        this.marquee = effect.area;
        return;
      case 'lift':
        this.#selection.set(effect.objects, 'pointer');
        this.#hand.lift(withContent(this.#movable(effect.objects), this.#board.document));
        return;
      case 'carry':
        this.#hand.carry(effect.by, effect.copies);
        return;
      case 'lay_down':
        this.#layDown();
        return;
      case 'put_back':
        this.#hand.release();
        return;
      case 'reshape':
        this.#previews.reshape(effect.object, effect.box);
        return;
      case 'reconnect':
        this.#reconnect(effect);
        return;
      case 'check': {
        const { object, field, paragraph, checked } = effect;
        this.#emit({ type: 'check', object, field, paragraph, checked: !checked });
        return;
      }
      case 'pick':
      case 'choose_assignee':
      case 'take_assignee':
        this.#emit(effect);
        return;
      case 'choose_end':
        this.#chosenPart = effect;
        return;
      case 'choose_caption':
        this.#chosenPart = { object: effect.object, caption: effect.field };
        return;
      case 'move_caption':
        this.#moveCaption(effect);
        return;
      case 'loosen': {
        const entry = this.#scene.get(effect.object);
        if (entry === undefined) return;
        this.#withLaterWork(({ loosenOperations }) => {
          this.#commitSome(loosenOperations([entry], [effect.end]));
        });
        return;
      }
      case 'bend':
        this.#bend(effect.object, effect.from, effect.to);
        return;
      case 'rearrange':
        this.#rearrange(effect.object, effect.grip, effect.from, effect.to);
        return;
      case 'fit_line':
        this.#fitLine(effect.object, effect.grip);
        return;
      case 'unbend':
        this.#previews.change(effect.object, { bend: 0 });
        this.#saveReshaped();
        return;
      case 'scale': {
        const objects = this.#movable(this.#selection.ids);
        const scaled = withContent(objects, this.#board.document);
        this.#previews.scale(scaled, effect.from, effect.to);
        return;
      }
      case 'finish_reshape':
        this.#saveReshaped();
        return;
      case 'cancel_reshape':
        this.#previews.finishReshape();
        return;
      case 'offer': {
        const { object, isNew, by } = this.#previews.offer(effect.template, effect.at);
        if (isNew) this.#hand.lift([object]);
        this.#hand.carry(by);
        return;
      }
      case 'withdraw':
        this.#hand.release();
        this.#previews.withdraw();
        return;
      case 'place':
        this.#place(effect.template, effect.at);
        return;
      case 'connect':
        this.#connect(effect.from, effect.to, effect);
        return;
      case 'finish_connect':
        this.#finishConnecting(effect.at);
        return;
      case 'cancel_connect':
        this.#connection = null;
        this.#previews.withdraw();
        return;
      case 'follow':
        this.#follow(effect.object, effect.side);
        return;
      case 'draw':
        this.#previews.draw(effect.template, effect.corner);
        return;
      case 'create':
        this.#create(effect.template, effect.corner, this.#previews.withdraw()?.object);
        return;
      case 'erase':
        this.#erasing.add(effect, this.#board.settings.eraser);
        this.#previews.erase(this.#erasing.touched.keys(), this.#erasing.remains());
        return;
      case 'finish_erase':
        this.#finishErasing();
        return;
      case 'cancel_erase':
        this.#erasing.cancel();
        this.#previews.erase([], []);
        return;
      case 'open_room':
        this.#startRoom(effect.axis, effect.line);
        return;
      case 'room_for_note':
        this.#makeRoomForNote(effect.at);
        return;
      case 'widen_room':
        this.#widenRoom(effect.distance, effect.isExact);
        return;
      case 'finish_room':
        this.#finishRoom();
        return;
      case 'cancel_room':
        this.#room.cancel();
    }
  }

  /** Own hidden notes stay where they are. */
  #openRoom(axis: 'x' | 'y', line: number): RoomPlan {
    const isFixed = this.#board.settings.isFixed ?? (() => false);
    return this.#room.open(axis, line, this.#openDocument, isFixed);
  }

  /** With a pointer, whoever makes room does not hear from the start how far that is possible. */
  #startRoom(axis: 'x' | 'y', line: number): void {
    const { least, most } = this.#openRoom(axis, line);
    if (least === 0 && most === 0) this.#emit({ type: 'nothing_beyond', axis });
  }

  #makeRoomForNote(at: Point): void {
    const axis = axisAt(at, this.#open.layers);
    const { width, height } = startSizeOf(this.#board.settings.templates.note);
    this.#startRoom(axis, at[axis]);
    this.#widenRoom((axis === 'x' ? width : height) + placeGap, false);
    this.#finishRoom();
  }

  #widenRoom(distance: number, isExact: boolean): void {
    const { grid = null } = this.#board.settings;
    const snap = (wanted: number): number =>
      grid === null || isExact
        ? this.#viewport.snap({ x: wanted, y: 0 }).x
        : Math.round(wanted / grid.size) * grid.size;
    this.#room.widen(distance, this.#openDocument, snap);
  }

  #finishRoom(): void {
    const operations = this.#room.finish(this.#openDocument);
    // Whoever has moved nothing tries it at another place.
    if (operations.length === 0) return;
    if (this.tool === 'room' && !this.toolKept) this.tool = 'select';
    this.#commit(operations, this.#selection.ids);
  }

  /** Without a trace. */
  #giveUpPlan(): void {
    this.#room.cancel();
    if (this.#grid === null) return;
    this.#grid = null;
    this.#previews.finishReshape();
  }

  /** Whether at least two selected things are free to be put in order. */
  get canFormGrid(): boolean {
    return this.#mayReshape && this.selected.units.length > 1;
  }

  formGrid(): GridSession | null {
    this.abort();
    this.#giveUpPlan();
    this.#stopWriting();
    if (!this.canFormGrid || !areLaterPartsHere()) return null;
    const { ids } = this.#selection;
    const { GridChoice, gridParts } = later();
    const grid = new GridChoice(gridParts(this.selected.units, this.#sceneFor(ids)));
    this.#grid = grid;
    this.#showGrid(grid);
    const ifOpen = (act: () => void): void => {
      if (this.#grid === grid) act();
      this.#board.changed();
    };
    const choose = (act: () => void): void => {
      ifOpen(() => {
        const before = grid.columns;
        act();
        if (grid.columns !== before) this.#showGrid(grid);
      });
    };
    return {
      get columns() {
        return grid.columns;
      },
      step: (by) => {
        choose(() => {
          grid.step(by);
        });
      },
      widen: (by) => {
        choose(() => {
          grid.widen(by / this.#viewport.camera.view.zoom);
        });
      },
      finish: () => {
        ifOpen(() => {
          this.#grid = null;
          this.#saveReshaped();
        });
      },
      cancel: () => {
        ifOpen(() => {
          this.#giveUpPlan();
        });
      },
    };
  }

  #showGrid(grid: GridChoice): void {
    this.#previews.changeAll(grid.changes(this.#board.document));
    this.#board.changed();
  }

  makeRoom(axis: 'x' | 'y'): RoomSession {
    this.#giveUpPlan();
    this.abort();
    this.#stopWriting();
    const { camera } = this.#viewport;
    const bounds = this.#board.selectionBounds;
    const { width, height } = camera.size;
    const corner =
      bounds === null
        ? { x: width / 2, y: height / 2 }
        : { x: bounds.x + bounds.width, y: bounds.y + bounds.height };
    const plan = this.#openRoom(axis, camera.toBoard(corner)[axis]);
    this.#board.changed();
    const ifOpen = (act: () => void) => (): void => {
      if (this.#room.plan === plan) act();
      this.#board.changed();
    };
    return {
      least: plan.least,
      most: plan.most,
      held: plan.held.size,
      widen: (distance) => {
        ifOpen(() => {
          this.#room.widen(distance, this.#openDocument, (wanted) => wanted);
        })();
      },
      finish: ifOpen(() => {
        this.#finishRoom();
      }),
      cancel: ifOpen(() => {
        this.#room.cancel();
      }),
    };
  }

  /** What shows the room that is being made, or where that would be. */
  roomMarks(visible: Rect): Mark[] {
    if (this.hoverPoint === null || !this.#makesRoom || this.gesture !== 'none') {
      return this.#room.marks(visible);
    }
    const at = this.#viewport.camera.toBoard(this.hoverPoint);
    const axis = axisAt(at, this.#open.layers);
    return [lineMark(axis, at[axis], visible)];
  }

  #commit(
    operations: readonly Operation[],
    select: readonly Id[],
    texts: readonly OwnText[] = [],
  ): void {
    const { document } = this.#board;
    this.#save(
      withHolders(operations, document, (id) => this.#heightOf(id)),
      select,
      texts,
    );
  }

  /** As it is, for changes that leave everything in its frame. */
  #save(
    operations: readonly Operation[],
    select: readonly Id[],
    texts: readonly OwnText[] = [],
  ): void {
    this.#emit({
      type: 'commit',
      operations: [...operations],
      select: [...select],
      ...(texts.length > 0 && { texts }),
    });
  }

  /** Changes of what is selected, if there are any. */
  #commitSome(operations: readonly Operation[]): void {
    if (operations.length > 0) this.#commit(operations, this.#selection.ids);
  }

  #heightOf(id: Id): number | undefined {
    return this.#scene.get(id)?.box.height;
  }

  /** Without what is locked or protected, or holds something protected. */
  #movable(ids: readonly Id[]): Id[] {
    return ids.filter((id) => {
      const entry = this.#scene.get(id);
      return entry !== undefined && !this.#scene.isAnchored(entry.object);
    });
  }

  #emit(intent: Intent): void {
    this.#options.onIntent(intent);
  }

  #layDown(): void {
    const by = this.carriedBy;
    const { held: hand } = this.#hand;
    const held = this.#selection.ids.filter((id) => hand?.objects.has(id) === true);
    const isMoved = by.x !== 0 || by.y !== 0;
    if (hand?.copies === true) {
      this.#hand.release();
      if (isMoved && held.length > 0) this.#emit({ type: 'duplicate', objects: held, by });
      return;
    }
    const { splitting } = this;
    const operations = isMoved ? this.#laidDown(held, by) : [];
    this.#hand.release();
    if (operations.length === 0) return;
    const [only] = held;
    const rect = only === undefined ? null : this.#rectOf(only);
    const { ids } = this.#selection;
    // No frame stays behind that could hold something else now.
    if (held.length === this.#board.document.size) this.#save(operations, ids);
    else if (only === undefined || rect === null) this.#commit(operations, ids);
    else this.#commitStep(splitting, { object: only, rect: moved(rect, by) }, operations, ids);
  }

  #laidDown(held: readonly Id[], by: Point): Operation[] {
    const scene = this.#sceneFor(held);
    const operations = layDownOperations(scene, this.#board.document, held, by);
    // A note only this person sees may lie on a stack, but the stack does not count it.
    return this.#areApart(held) ? operations : withPlacesInHolders(operations, scene, held, by);
  }

  /** How far the hand has moved, as it is shown and saved. */
  get carriedBy(): Point {
    const { offset } = this.#hand;
    const onPixels = this.#viewport.snap(offset);
    const { grid = null } = this.#board.settings;
    const isOnGrid = grid !== null && !this.#isSnappingOff;
    // What lines up with a neighbour or the grid lies exactly there.
    const isLinedUp = (axis: 'x' | 'y'): boolean =>
      isOnGrid || this.#guides.some((guide) => guide.axis === axis);
    return {
      x: isLinedUp('x') ? rounded(offset.x) : onPixels.x,
      y: isLinedUp('y') ? rounded(offset.y) : onPixels.y,
    };
  }

  #place(template: ObjectTemplate, middle: Point): void {
    const by = this.carriedBy;
    const { splitting } = this;
    const offered = this.#previews.withdraw();
    if (offered === null) {
      const below = this.#keepsApart ? null : this.#splitBy(template, middle);
      this.#create(template, placeAround(template, middle), undefined, below);
      return;
    }
    this.#hand.release();
    const { object, from } = offered;
    this.#create(template, { x: from.x + by.x, y: from.y + by.y }, object, splitting);
  }

  #finishErasing(): void {
    const onlyIf = [...this.#erasing.touched.keys()].slice(0, limits.presenceObjects);
    const operations = this.#erasing.finish(() => this.#options.newId());
    this.#previews.erase([], []);
    if (operations.length === 0) return;
    this.#emit({ type: 'commit', operations, select: [], onlyIf });
  }

  /** New objects are selected and take text at once. They can become a step in a connector. */
  #create(
    template: ObjectTemplate,
    at: Point,
    id: Id = this.#options.newId(),
    connector: Id | null = null,
  ): void {
    const corner = { x: rounded(at.x), y: rounded(at.y) };
    const scene = this.#sceneFor([], template.kind);
    const { object, operation } = createObject(template, id, corner, topOrder(scene));
    const rect = { ...corner, ...startSizeOf(template) };
    // Empty text is not worth saving. It is created with its first character.
    const isDraft = template.kind === 'text';
    // The pen goes on with the next line.
    if (template.kind === 'stroke') {
      this.#commit([operation], []);
      return;
    }
    if (isDraft) this.#board.setDraft(object);
    else {
      const isApart = template.kind === 'note' && this.#hidesNotes;
      const created = isApart ? operation : createdInHolder(operation, object, rect, scene);
      this.#commitStep(connector, { object: id, rect }, [created], [id]);
    }
    if (!this.toolKept) this.tool = 'select';
    this.#selection.set([id], 'pointer');
    this.#write(id, 'end');
  }

  startConnecting(from: Id): void {
    const entry = this.#open.get(from);
    if (this.#board.settings.readOnly || entry === undefined) return;
    this.#stopWriting();
    const start = { object: from, side: null };
    this.#perform(this.#gestures.adopt(connecting(start), this.#context));
    const { camera } = this.#viewport;
    this.#connect(
      start,
      this.hoverPoint === null ? centerOf(entry.rect) : camera.toBoard(this.hoverPoint),
    );
  }

  #connect(
    from: ConnectorStart,
    to: Point,
    { isExact, isInSteps } = { isExact: false, isInSteps: false },
  ): void {
    const start = this.#startOf(from, isExact);
    if (start === null) return;
    const { zoom } = this.#viewport.camera.view;
    this.#showConnection(start, endFrom(this.#open, to, start, { zoom, isExact, isInSteps }));
  }

  #reconnect({
    object: id,
    end: moved,
    to,
    isExact,
    isInSteps,
  }: Extract<Effect, { type: 'reconnect' }>): void {
    const connector = this.#scene.get(id)?.object;
    if (connector?.kind !== 'connector') return;
    const { start, end, ...look } = connector.props;
    const fixed = moved === 'start' ? end : start;
    const { zoom } = this.#viewport.camera.view;
    const next = endFrom(this.#open, to, fixed, { zoom, isExact, isInSteps });
    this.#led = next;
    this.#chosenPart = { object: id, end: moved };
    const ends = moved === 'start' ? { start: next, end } : { start, end: next };
    const template = { kind: 'connector', props: { ...look, ...ends } } as const;
    const { props } = connectorBetween(template, ends.start, ends.end, this.#open);
    this.#previews.change(id, { [moved]: props[moved] });
    this.#scene.route(Infinity);
  }

  #bend(id: Id, from: Point, to: Point): void {
    // As it was before, because the preview is bent already.
    const connector = this.#board.document.get(id);
    if (connector?.kind !== 'connector') return;
    const middle = this.#scene.bendPointOf(connector);
    if (middle === null) return;
    const target = { x: middle.x + to.x - from.x, y: middle.y + to.y - from.y };
    this.#previews.change(id, { bend: rounded(this.#scene.bendTowards(connector, target)) });
    this.#scene.route(Infinity);
  }

  #moveCaption({
    object: id,
    field,
    from,
    to,
    isExact,
  }: Extract<Effect, { type: 'move_caption' }>) {
    const entry = this.#scene.get(id);
    // As it was before, because the preview has moved it already.
    const before = this.#board.document.get(id);
    const start = before?.kind === 'connector' ? placeOfCaption(before.props, field) : null;
    const caption = entry && this.#scene.captionsOf(entry).find((each) => each.field === field);
    if (entry === undefined || caption === undefined || start === null) return;
    const by = { x: to.x - from.x, y: to.y - from.y };
    const { zoom } = this.#viewport.camera.view;
    const drag = { start, by, isExact, zoom };
    const change = this.#laterWork.ready?.captionDragged(entry, caption, drag);
    if (change === undefined) return;
    this.#previews.change(id, change);
    this.#scene.route(Infinity);
  }

  /** What lies in lanes moves along at once. Nothing moves if something protected had to. */
  #rearrange(id: Id, grip: LineGrip, from: Point, to: Point): void {
    const document = this.#openDocument;
    // As it was before, because the preview has changed already.
    const object = document.get(id);
    const entry = this.#scene.get(id);
    if (!isLined(object) || entry === undefined) return;
    const by = { x: to.x - from.x, y: to.y - from.y };
    const { lineDragged, withMoved } = later().lineGrips;
    const change = lineDragged(object, grip, by, this.#scene.sizesOf(entry));
    const changes = withMoved(object, change, document, (each) => this.#heightOf(each));
    const isPossible = [...changes.keys()].every((each) => {
      const object = document.get(each);
      return object === undefined || !this.#scene.isProtected(object);
    });
    this.#previews.changeAll(isPossible ? changes : new Map());
    this.#root.style.cursor = isPossible ? cursorFor(grip, this.#scene.get(id)) : 'not-allowed';
  }

  #fitLine(id: Id, grip: LineGrip): void {
    const object = this.#scene.get(id)?.object;
    if (!isLined(object)) return;
    const change = later().lineGrips.lineFitted(object, grip, this.#scene);
    this.#previews.changeAll(new Map([[id, change]]));
    this.#saveReshaped();
  }

  #saveReshaped(): void {
    const operations = this.#previews.finishReshape();
    if (operations.length > 0) this.#commit(operations, this.#selection.ids);
  }

  #startOf(from: ConnectorStart, isExact: boolean): ConnectorEnd | null {
    if ('point' in from) {
      const { zoom } = this.#viewport.camera.view;
      return endBelow(this.#open, from.point, null, { zoom, isExact });
    }
    const entry = this.#open.get(from.object);
    return entry === undefined ? null : endAt(entry, from.side);
  }

  #showConnection(start: ConnectorEnd, end: ConnectorEnd): void {
    const { connector } = this.#board.settings.templates;
    const template = connectorBetween(connector, start, end, this.#open);
    this.#connection = { template, from: start.object };
    this.#led = end;
    this.#previews.draw(template, ORIGIN);
    // A preview shows the way it will have.
    this.#scene.route(Infinity);
  }

  /** Ends a connector at an object that a person has reached with the keyboard. */
  #finishAt(target: Id): void {
    const connection = this.#connection;
    const entry = this.#open.get(target);
    if (connection === null || entry === undefined || target === connection.from) return;
    this.#showConnection(connection.template.props.start, endAt(entry, null));
    this.#finishConnecting(this.#viewport.camera.toScreen(centerOf(entry.rect)));
    this.abort();
  }

  #finishConnecting(at: Point): void {
    const connection = this.#connection;
    const id = this.#previews.withdraw()?.object;
    this.#connection = null;
    if (connection === null || id === undefined) return;
    const { template, from } = connection;
    const { operation } = createObject(template, id, ORIGIN, topOrder(this.#open));
    if (!this.toolKept) this.tool = 'select';
    if (template.props.end.object === null && from !== null) {
      // It was made from a template for connectors.
      const connector = operation as Extract<typeof operation, { kind: 'connector' }>;
      this.#emit({ type: 'offer_target', at, from, connector });
      return;
    }
    this.#commit([operation], [id]);
    this.#selection.set([id], 'pointer');
  }

  /** Kinds that cannot simply be repeated let the person choose what comes next. */
  #follow(from: Id, side: Side): void {
    const entry = this.#open.get(from);
    if (entry === undefined || this.#board.settings.readOnly) return;
    // The next note would be hidden, and a connector shows where it is.
    if (entry.object.kind === 'note' && this.#apart?.takesNotes === true) return;
    const { connector } = this.#board.settings.templates;
    const order = topOrder(this.#open);
    this.#withLaterWork(({ followingObject, middleOfFollowing }) => {
      const following = followingObject(this.#open, entry, side, connector, {
        newId: () => this.#options.newId(),
        orders: [order, orderBetween(order, null)],
      });
      if (following === null) {
        const middle = middleOfFollowing(this.#open, entry, side);
        this.#connect({ object: from, side }, middle);
        this.#finishConnecting(this.#viewport.camera.toScreen(middle));
        return;
      }
      const { object, operations } = following;
      this.#commit(operations, [object]);
      this.#selection.set([object], 'pointer');
      this.#board.reveal(object);
      this.#write(object, 'end');
    });
  }

  #insertStep(): void {
    const [only, second] = this.#selection.ids;
    const { settings } = this.#board;
    if (settings.readOnly || only === undefined || second !== undefined) return;
    const input = {
      scene: this.#open,
      document: this.#openDocument,
      hidesNotes: this.#hidesNotes,
      template: settings.templates.shape,
      isFixed: settings.isFixed ?? (() => false),
      newId: () => this.#options.newId(),
    };
    this.#withLaterWork(({ insertStep }) => {
      const step = insertStep(only, input);
      if (step === null) return;
      const { object, operations, texts } = step;
      this.#commit(operations, [object], texts);
      this.#selection.set([object], 'pointer');
      this.#board.reveal(object);
      this.#write(object, 'end');
    });
  }

  /** Whoever points at the line itself wants to write something new there. */
  #writeOn(connector: ObjectOf<'connector'>, entry: SceneObject, caret: 'end' | Point): void {
    const point = caret === 'end' ? null : this.#viewport.camera.toBoard(caret);
    const [first] = captionsOf(connector);
    const field =
      point === null
        ? (this.chosenCaption ?? first?.field ?? null)
        : this.#scene.fieldAt(entry, point);
    if (field !== null) {
      this.#emit({ type: 'write', object: connector, field, draft: false, caret });
      return;
    }
    this.#addCaption(connector, ({ shareNear }) =>
      point === null ? 0.5 : shareNear(entry, point),
    );
  }

  #addCaption(connector: ObjectOf<'connector'>, shareOf: (work: LaterWork) => number): void {
    this.#withLaterWork((work) => {
      const added = work.withCaption(connector, shareOf(work), this.#options.newId());
      if (added === null) return;
      this.#chosenPart = { object: connector.id, caption: added.field };
      this.#emit({ type: 'write', ...added, draft: true, caret: 'end' });
    });
  }

  #write(id: Id, caret: 'end' | Point): void {
    const entry = this.#scene.get(id);
    if (entry === undefined || this.#board.settings.readOnly) return;
    const { object } = entry;
    if (object.kind === 'stack' && object.props.fan === 'closed') {
      const [top] = this.#scene.notesIn(id);
      if (top === undefined) return;
      this.#selection.set([top.id], 'pointer');
      this.#write(top.id, caret);
      return;
    }
    if (object.kind === 'pad') {
      this.#takeFrom(id);
      return;
    }
    if (object.kind === 'connector') {
      this.#writeOn(object, entry, caret);
      return;
    }
    const meant =
      caret === 'end' ? null : this.#scene.fieldAt(entry, this.#viewport.camera.toBoard(caret));
    const field = meant ?? mainFieldOf(object);
    if (field === null) return;
    this.#emit({ type: 'write', object, field, draft: id === this.#board.draft, caret });
  }

  /** The note a pad gives away, null if it gives none to this person right now. */
  #noteFrom(id: Id): ObjectTemplate<'note'> | null {
    const { closedPads, readOnly, templates } = this.#board.settings;
    const object = this.#scene.get(id)?.object;
    if (object?.kind !== 'pad' || readOnly || closedPads?.has(id) === true) return null;
    const { format, scale, color } = object.props;
    return { ...templates.note, props: { ...templates.note.props, format, scale, color, pad: id } };
  }

  /** The same as dragging a note away, onto free space. */
  #takeFrom(pad: Id): void {
    const template = this.#noteFrom(pad);
    if (template === null) return;
    this.#create(template, this.#board.freePlace(startSizeOf(template), template.kind));
    const [created] = this.#selection.ids;
    if (created !== undefined) this.#board.reveal(created);
  }

  #stopWriting(): void {
    if (this.#board.writing !== null) this.#emit({ type: 'stop_writing' });
  }

  #openMenu(at: Point | null): void {
    const { width, height } = this.#viewport.camera.size;
    const bounds = this.#board.selectionBounds;
    const atSelection = bounds === null ? null : { x: bounds.x, y: bounds.y + bounds.height };
    this.#emit({
      type: 'menu',
      at: at ?? atSelection ?? { x: width / 2, y: height / 2 },
      objects: [...this.#selection.ids],
    });
  }

  // Commands

  /** Returns false if the focus cannot move on. */
  run(command: Command): boolean {
    if (command.type === 'focus_next') return this.#moveFocus(1);
    if (command.type === 'focus_previous') return this.#moveFocus(-1);
    this.#act(command);
    return true;
  }

  #act(command: Exclude<Command, { type: 'focus_next' | 'focus_previous' }>): void {
    const { focus } = this.#selection;
    switch (command.type) {
      case 'select_all': {
        const isUncovered = uncovered(this.#scene, this.#board.settings.slide);
        this.#selection.set(
          this.#scene.selectable
            .filter(({ rect }) => isUncovered(rect))
            .map(({ object }) => object.id),
          'keyboard',
        );
        return;
      }
      case 'delete':
        this.#delete();
        return;
      case 'toggle_focused':
      case 'extend_focused':
        this.#selection.toggleFocus(command.type === 'extend_focused');
        return;
      case 'open_focused':
        if (focus === null || this.#board.settings.readOnly) return;
        if (this.gesture === 'connect') {
          this.#finishAt(focus);
          return;
        }
        if (this.#picks) {
          this.#emit({ type: 'pick', object: focus });
          return;
        }
        this.#selection.set([focus], 'keyboard');
        this.#write(focus, 'end');
        return;
      case 'cancel':
        this.#cancel();
        this.#board.settled();
        return;
      case 'place_at_center':
        this.#placeAtCenter();
        return;
      case 'multi_select':
        this.#multiSelect = command.on;
        return;
      case 'pick_objects':
        this.#picks = command.on;
        return;
      case 'nudge':
        this.#nudge(command);
        return;
      case 'take_note': {
        const [only, second] = this.#selection.ids;
        if (only !== undefined && second === undefined) this.#takeFrom(only);
        return;
      }
      case 'choose_end': {
        const connector = this.resizable?.object;
        if (connector?.kind !== 'connector') return;
        this.#chosenPart = { object: connector.id, end: command.end };
        return;
      }
      case 'choose_caption': {
        const connector = this.resizable?.object;
        if (connector?.kind !== 'connector') return;
        const captions = captionsOf(connector);
        const chosen = captions.findIndex(({ field }) => field === this.chosenCaption);
        const next = captions[(chosen + 1) % captions.length];
        if (next !== undefined) this.#chosenPart = { object: connector.id, caption: next.field };
        return;
      }
      case 'add_caption': {
        const connector = this.resizable?.object;
        if (connector?.kind !== 'connector') return;
        this.#addCaption(connector, ({ freeShare }) => freeShare(connector));
        return;
      }
      case 'reverse':
      case 'loosen_ends': {
        const { chosenEnd } = this;
        if (this.#board.settings.readOnly) return;
        const entries = this.#selection.ids.flatMap((id) => this.#scene.get(id) ?? []);
        const free = entries.filter(({ object }) => !this.#scene.isFixed(object));
        this.#withLaterWork(({ loosenOperations, reverseOperations }) => {
          this.#commitSome(
            command.type === 'reverse'
              ? reverseOperations(free)
              : loosenOperations(free, chosenEnd === null ? undefined : [chosenEnd]),
          );
        });
        return;
      }
      case 'follow': {
        const [only, second] = this.#selection.ids;
        if (only !== undefined && second === undefined) this.#follow(only, command.side);
        return;
      }
      case 'insert_step':
        this.#insertStep();
        return;
      case 'hold_hand':
        this.#handHeld = command.on;
        this.#showCursor();
        return;
      case 'hold_room':
        this.#roomHeld = command.on;
        this.#showCursor();
        return;
      case 'frame_selection':
        this.#frameSelection();
        return;
      case 'group':
        this.#group();
        return;
      case 'align':
      case 'ungroup':
      case 'lock':
      case 'unlock':
      case 'distribute':
      case 'to_front':
      case 'to_back':
      case 'to_top':
      case 'to_bottom':
      case 'even_font_sizes':
      case 'resize':
      case 'turn_to':
      case 'move_to':
        this.#edit(command);
    }
  }

  #cancel(): void {
    if (this.#gestures.isActive) this.abort();
    else if (this.chosenEnd !== null || this.chosenCaption !== null) this.#chosenPart = null;
    else if (this.#room.plan !== null || this.#grid !== null) this.#giveUpPlan();
    else if (this.tool !== 'select') this.setTool('select', false);
    else this.#selection.set([], 'keyboard');
  }

  #delete(): void {
    const { document, settings } = this.#board;
    const { chosenCaption } = this;
    const connector = this.resizable?.object;
    if (chosenCaption !== null && connector?.kind === 'connector') {
      this.#chosenPart = null;
      this.#withLaterWork(({ captionRemoval }) => {
        const { operations, texts } = captionRemoval(connector, chosenCaption);
        this.#commit(operations, [connector.id], texts);
      });
      return;
    }
    const saved = this.#movable(this.#selection.ids).filter((id) => document.get(id) !== undefined);
    if (settings.readOnly || saved.length === 0) return;
    // Topics go with everything that belongs to them, or it would be scattered over the board.
    const gone = new Set(saved.flatMap((id) => [id, ...this.#scene.topicsBelow(id)]));
    const operations = deleteOperations(gone, document, (id) => this.#heightOf(id));
    this.#emit({
      type: 'commit',
      operations: withPlacesOutside(operations, this.#sceneFor(saved), gone),
      select: [],
    });
    this.#selection.set([], 'keyboard');
  }

  /** The end that the keyboard moves, as long as its connector is selected alone. */
  get chosenEnd(): ConnectorEndGrip | null {
    const chosen = this.#chosenPart;
    if (chosen === null || !('end' in chosen)) return null;
    return this.resizable?.object.id === chosen.object ? chosen.end : null;
  }

  /** The text that the keyboard moves, as long as its connector is selected alone. */
  get chosenCaption(): string | null {
    const chosen = this.#chosenPart;
    const connector = this.resizable?.object;
    if (chosen === null || !('caption' in chosen) || connector?.kind !== 'connector') return null;
    const { object, caption } = chosen;
    const isThere = captionsOf(connector).some(({ field }) => field === caption);
    return connector.id === object && isThere ? caption : null;
  }

  /** What an end that somebody leads right now is at: an object, and a place if one is chosen. */
  get docking(): { readonly object: Id; readonly at: Point | null } | null {
    if (this.#gestures.name !== 'connect' || this.#led === null) return null;
    const { object, anchor, x, y } = this.#led;
    return object === null ? null : { object, at: anchor === null ? null : { x, y } };
  }

  #nudgeEnd(connector: SceneObject, end: ConnectorEndGrip, by: Point): void {
    const { id } = connector.object;
    this.#withLaterWork(({ endMovedBy }) => {
      const next = endMovedBy(connector, end, by, this.#open);
      if (next !== null) this.#commit([{ op: 'set', object: id, props: { [end]: next } }], [id]);
    });
  }

  #nudge({ dx, dy }: { dx: number; dy: number }): void {
    const { chosenEnd, chosenCaption, resizable } = this;
    if (chosenEnd !== null && resizable !== null) {
      this.#nudgeEnd(resizable, chosenEnd, { x: dx, y: dy });
      return;
    }
    if (chosenCaption !== null && resizable !== null) {
      this.#withLaterWork(({ captionNudged }) => {
        this.#commitSome(captionNudged(resizable, chosenCaption, { x: dx, y: dy }));
      });
      return;
    }
    const { ids } = this.#selection;
    const [first, second] = ids;
    if (first === undefined) {
      this.#viewport.camera.pan({ x: -dx * VIEW_STEP, y: -dy * VIEW_STEP });
      return;
    }
    if (second === undefined && this.#leadsToTopic(first, { x: dx, y: dy })) return;
    const operations = moveOperations(this.#board.document, this.#movable(ids), {
      x: dx,
      y: dy,
    });
    if (this.#board.settings.readOnly || operations.length === 0) return;
    this.#commit(operations, ids);
    this.#board.reveal(first);
  }

  /** The mind map decides where its topics are, so an arrow leads from one to the next. */
  #leadsToTopic(id: Id, towards: Point): boolean {
    if (this.#scene.get(id)?.object.kind !== 'mindmap_node') return false;
    const next = later().topicBeside(id, towards, this.#open);
    if (next === undefined) return false;
    if (next !== null) {
      this.#selection.set([next], 'keyboard');
      this.#selection.follow(next);
      this.#board.reveal(next);
      this.#board.showFocus();
    }
    return true;
  }

  #edit(command: EditCommand): void {
    const { ids } = this.#selection;
    if (this.#board.settings.readOnly) return;
    this.#withLaterWork(({ editOperations }) => {
      const { document } = this.#board;
      const operations = editOperations(command, new Set(ids), this.#sceneFor(ids), document);
      if (operations.length > 0) this.#commit(operations, ids);
    });
  }

  #group(): void {
    const { ids } = this.#selection;
    if (this.#board.settings.readOnly) return;
    const [selected, id] = [new Set(ids), this.#options.newId()];
    const scene = this.#sceneFor(ids);
    const opened = openLevels(selected, scene);
    this.#withLaterWork(({ arrangeOperations }) => {
      const operations = arrangeOperations({ type: 'group', id }, selected, scene, opened);
      if (operations.length > 0) this.#emit({ type: 'commit', operations, select: [...ids] });
    });
  }

  #frameSelection(): void {
    const { readOnly, templates } = this.#board.settings;
    if (readOnly) return;
    const id = this.#options.newId();
    const command = { type: 'frame', id, template: templates.frame } as const;
    const selected = new Set(this.#selection.ids);
    // Around what only this person sees there is nothing to frame for others.
    this.#withLaterWork(({ arrangeOperations }) => {
      const operations = arrangeOperations(command, selected, this.#open);
      if (operations.length === 0) return;
      // The command itself says what the frame holds.
      this.#emit({ type: 'commit', operations, select: [id] });
      this.#selection.set([id], 'keyboard');
      this.#write(id, 'end');
    });
  }

  #placeAtCenter(): void {
    const chosen = this.#template;
    if (chosen === null) return;
    const template = startingSmall(chosen);
    this.#create(template, this.#board.freePlace(startSizeOf(template), template.kind));
    const [created] = this.#selection.ids;
    if (created !== undefined) this.#board.reveal(created);
  }

  #moveFocus(step: 1 | -1): boolean {
    const next = this.#selection.moveFocus(
      step,
      this.#viewport.camera.visible,
      uncovered(this.#scene, this.#board.settings.slide),
    );
    if (next === null) return false;
    this.#board.reveal(next);
    this.#board.showFocus();
    return true;
  }

  /** Returns whether the view follows a pointer that rests near the edge. */
  panAtEdge(elapsed: number): boolean {
    const input = this.#lastInput;
    if (!this.#gestures.pansAtEdge || input === null) return false;
    const { width, height } = this.#viewport.camera.size;
    const by = {
      x: edgeSpeed(input.at.x, width) * elapsed,
      y: edgeSpeed(input.at.y, height) * elapsed,
    };
    if (by.x === 0 && by.y === 0) return false;
    this.#viewport.camera.pan(by);
    // The pointer rests, but the board below it has moved.
    const repeated = { ...input, type: 'move' } as const;
    this.#perform(this.#gestures.handle(repeated, this.#begin, this.#context));
    return true;
  }

  #rectOf(id: Id): Rect | null {
    return this.#scene.get(id)?.rect ?? null;
  }
}

export function creates(tool: Tool): tool is ToolKind {
  return !['select', 'hand', 'comment', 'eraser', 'room', 'laser'].includes(tool);
}

/** By a marquee. A frame or lanes count only as a whole, so that its content can be selected alone. */
function isCaught({ object, rect, way }: SceneObject, area: Rect): boolean {
  if (holdsAnything(object)) return encloses(area, rect);
  return object.kind === 'connector' ? touches(way, area) : intersects(rect, area);
}

/** How fast the view follows a pointer near an edge, in CSS pixels per millisecond. */
function edgeSpeed(position: number, length: number): number {
  const before = clamp(1 - position / EDGE, 0, 1);
  const after = clamp(1 - (length - position) / EDGE, 0, 1);
  return (before - after) * FASTEST_EDGE_PAN;
}
