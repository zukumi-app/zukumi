import type { Id, Point, Rect } from '@zukumi/model';
import type {
  Command,
  EngineOptions,
  GestureName,
  GridSession,
  ObjectTemplate,
  RoomSession,
  Tool,
} from '../contract.ts';
import { centerOf, clamp } from '../geometry.ts';
import type { Mark } from '../render/encode.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import type { Guide } from '../snapping/snap.ts';
import { comment as commentTool } from '../tools/comment.ts';
import { connecting } from '../tools/connect.ts';
import { drawStroke } from '../tools/draw.ts';
import { erase as eraser } from '../tools/erase.ts';
import { laser as laserTool } from '../tools/laser.ts';
import { hand as handTool } from '../tools/navigate.ts';
import { carryNew, place } from '../tools/place.ts';
import { room as roomTool } from '../tools/room.ts';
import { select as selectTool } from '../tools/select.ts';
import type { Begin, ConnectorGrip, Effect, PointerInput, Scalable } from '../tools/tool.ts';
import { Acting, type Surroundings, type Things } from './acting.ts';
import { Commanding } from './commanding.ts';
import { startingSmall } from './commands.ts';
import type { ConnectionPoint } from './connection-points.ts';
import { Effects } from './effects.ts';
import { unitOf } from './grouping.ts';
import { LateJoining } from './late-joining.ts';
import type { NamedPeople } from './name-tag.ts';
import { Placing, type Waiting } from './placing.ts';
import { Plans } from './plans.ts';
import { listenToPointers, type PointerRoot, type WheelHost } from './pointer-events.ts';
import { Pointing } from './pointing.ts';
import type { SelectionSummary } from './selection-summary.ts';

const EDGE = 34;
const FASTEST_EDGE_PAN = 0.9;

/** Turns input and commands into changes of view and selection, and into intents for the document. */
export class Interaction {
  readonly #acting: Acting;
  readonly #plans: Plans;
  readonly #pointing: Pointing;
  readonly #placing: Placing;
  readonly #joining: LateJoining;
  readonly #effects: Effects;
  readonly #commanding: Commanding;
  /** Whether a finger was put down during writing. It may turn out to be a resting hand. */
  #mayEndWriting = false;

  constructor(
    root: PointerRoot,
    options: Pick<EngineOptions, 'newId' | 'onIntent'>,
    things: Things,
    board: Surroundings,
  ) {
    const acting = new Acting(root, options, things, board);
    const abort = (): void => {
      this.abort();
    };
    this.#acting = acting;
    this.#plans = new Plans(acting, abort);
    this.#pointing = new Pointing(acting, this.#plans);
    this.#placing = new Placing(acting, this.#pointing);
    this.#joining = new LateJoining(acting, this.#placing);
    const doers = {
      plans: this.#plans,
      pointing: this.#pointing,
      placing: this.#placing,
      joining: this.#joining,
    };
    this.#effects = new Effects(acting, doers);
    this.#commanding = new Commanding(acting, {
      ...doers,
      abort,
      setTool: (tool) => {
        this.setTool(tool, false);
      },
    });
  }

  // What the board and the page want to know

  get tool(): Tool {
    return this.#acting.tool;
  }

  get toolKept(): boolean {
    return this.#acting.toolKept;
  }

  /** The object under the pointer. */
  get hovered(): Id | null {
    return this.#acting.hovered;
  }

  /** The pad under the pointer, if a drag would take a note off it. */
  get padBelow(): Id | null {
    return this.#pointing.padBelow;
  }

  /** CSS pixels, null if the pointer is somewhere else. */
  get hoverPoint(): Point | null {
    return this.#acting.hoverPoint;
  }

  get marquee(): Rect | null {
    return this.#acting.marquee;
  }

  get selected(): SelectionSummary {
    return this.#acting.selected;
  }

  get guides(): readonly Guide[] {
    return this.#acting.guides;
  }

  get carriedBy(): Point {
    return this.#acting.carriedBy;
  }

  get resizable(): SceneObject | null {
    return this.#acting.resizable;
  }

  get scalable(): Scalable | null {
    return this.#acting.scalable;
  }

  /** The end or the point of a connector that keys mean. */
  get chosenGrip(): ConnectorGrip | null {
    const { chosenEnd, chosenPoint } = this.#acting;
    return chosenPoint === null ? chosenEnd : `point-${String(chosenPoint)}`;
  }

  get chosenCaption(): string | null {
    return this.#acting.chosenCaption;
  }

  get chosenLine(): Acting['chosenLine'] {
    return this.#acting.chosenLine;
  }

  /** Without the selected one, which shows its grips anyway. */
  get tableBelow(): Id | null {
    const { tableBelow, selection } = this.#acting;
    const showsGrips = tableBelow !== null && selection.has(tableBelow);
    return showsGrips || this.isActive ? null : tableBelow;
  }

  /** The line of a table that a press would drag, or that is being dragged. */
  get lineBelow(): Acting['lineBelow'] {
    return this.#acting.lineBelow;
  }

  get docking(): { readonly object: Id; readonly at: Point | null } | null {
    return this.#joining.docking;
  }

  get connectionPoints(): readonly ConnectionPoint[] {
    return this.#pointing.connectionPoints;
  }

  /** Whether the pointer rests on a person in charge. */
  get isOverAssignee(): boolean {
    return this.#pointing.circleBelow !== null;
  }

  /** Who is to be named: below the pointer, or everybody on what is in focus or selected alone. */
  get named(): NamedPeople | null {
    if (this.isActive) return null;
    const { selection, onlySelected } = this.#acting;
    const object = selection.shownFocus ?? onlySelected;
    return this.#pointing.circleBelow ?? (object === null ? null : { object, people: null });
  }

  get waiting(): Waiting | null {
    return this.#placing.waiting;
  }

  get landingMarks(): Mark[] {
    return this.#placing.landingMarks;
  }

  /** What a figure in the hand would be dropped on. */
  get aimedAt(): Id | null {
    return this.#acting.aimedAt;
  }

  get splitting(): Id | null {
    return this.#placing.splitting;
  }

  /** What the person means: below the pointer or in focus, and an object that is selected alone. */
  get pointedAt(): readonly Id[] {
    const { hovered, selection } = this.#acting;
    const { ids, shownFocus } = selection;
    const pointed = hovered ?? shownFocus;
    return [...(pointed === null ? [] : [pointed]), ...(ids.length === 1 ? ids : [])];
  }

  get gesture(): GestureName {
    return this.#plans.gesture;
  }

  get isActive(): boolean {
    return this.#acting.gestures.isActive;
  }

  /** Whether the gesture may go on just because time passes. */
  get isWaiting(): boolean {
    return this.#acting.gestures.isWaiting;
  }

  get canFormGrid(): boolean {
    return this.#plans.canFormGrid;
  }

  roomMarks(visible: Rect): Mark[] {
    return this.#plans.roomMarks(visible);
  }

  // What the page asks for

  wait(now: number): void {
    this.#respond(this.#acting.gestures.wait(now, this.#pointing.context));
  }

  forgetMissing(): void {
    const { hovered } = this.#acting;
    if (hovered !== null && this.#acting.rectOf(hovered) === null) this.#acting.hovered = null;
    this.#plans.forgetMissing();
  }

  /** For the page, which has to know at once whether the next key belongs to a text. */
  select(ids: readonly Id[]): void {
    this.#acting.selection.set(ids, 'program');
    this.#acting.board.settled();
  }

  setTool(tool: Tool, keep: boolean): void {
    this.abort();
    this.#plans.giveUp();
    this.#acting.tool = tool;
    this.#acting.toolKept = keep;
    this.#acting.hasMetPen = false;
    this.#acting.board.settled();
  }

  beginPlacing(template: ObjectTemplate, pointer: number): void {
    const { isReadOnly, root, gestures } = this.#acting;
    if (isReadOnly) return;
    root.setPointerCapture(pointer);
    this.#acting.stopWriting();
    const gesture = carryNew(startingSmall(template), pointer);
    this.#perform(gestures.adopt(gesture, this.#pointing.context, pointer));
  }

  startConnecting(from: Id): void {
    const { open, isReadOnly, gestures, viewport, hoverPoint } = this.#acting;
    const entry = open.get(from);
    if (isReadOnly || entry === undefined) return;
    this.#acting.stopWriting();
    const start = { object: from, side: null };
    this.#perform(gestures.adopt(connecting(start), this.#pointing.context));
    const to = hoverPoint === null ? centerOf(entry.rect) : viewport.camera.toBoard(hoverPoint);
    this.#joining.use((joining) => {
      joining.connect(start, to);
    });
  }

  formGrid(): GridSession | null {
    return this.#plans.formGrid();
  }

  makeRoom(axis: 'x' | 'y'): RoomSession {
    return this.#plans.makeRoom(axis);
  }

  /** Returns false if the focus cannot move on. */
  run(command: Command): boolean {
    return this.#commanding.run(command);
  }

  /** Ends a gesture without a trace. */
  abort(): void {
    this.#perform(this.#acting.gestures.abort(this.#pointing.context));
    this.#afterInput();
  }

  // Pointers

  /** Follows the pointers until the signal ends it. */
  listen(host: WheelHost, signal: AbortSignal): void {
    const acting = this.#acting;
    const { board, viewport, root } = acting;
    const { camera } = viewport;
    const stop = listenToPointers(host, root, {
      settings: () => board.settings,
      pointer: (input) => {
        this.#onPointer(input);
      },
      lose: (pointer) => {
        this.#perform(acting.gestures.lose(pointer, this.#pointing.context));
        this.#afterInput();
      },
      hover: (at, device, exact, time) => {
        acting.isSnappingOff = exact;
        this.#pointing.hover(at, device, time);
      },
      scroll: (by) => {
        acting.approachedAt = performance.now();
        camera.pan(by);
        board.changed();
      },
      zoom: (factor, anchor) => {
        acting.approachedAt = performance.now();
        camera.zoom(factor, anchor);
        board.changed();
      },
      menu: (at, object) => {
        this.#askForMenu(at, object);
      },
    });
    signal.addEventListener('abort', stop);
  }

  #askForMenu(at: Point | null, object: Id | null): void {
    this.abort();
    const { selection, scene } = this.#acting;
    const { ids } = selection;
    const meant = object ?? (at === null && ids.length === 0 ? selection.focus : null);
    if (meant !== null && !selection.has(meant)) {
      selection.set(unitOf(meant, new Set(ids), scene), 'keyboard');
    }
    this.#acting.openMenu(at);
  }

  #onPointer(input: PointerInput): void {
    const acting = this.#acting;
    const { gestures } = acting;
    if (!gestures.accepts(input)) return;
    if (input.type === 'down') this.#prepareFor(input);
    acting.lastInput = input;
    const isTap = input.type === 'up' && gestures.name !== 'pan';
    this.#respond(gestures.handle(input, this.#begin, this.#pointing.context), isTap);
    this.#afterInput();
    if (input.type === 'up') acting.board.settled();
  }

  #prepareFor({ device, button }: PointerInput): void {
    const acting = this.#acting;
    this.#stay();
    acting.selection.isFocusShown = false;
    this.#mayEndWriting = device === 'touch' && acting.board.writing !== null;
    if (device !== 'touch') acting.stopWriting();
    if (device === 'pen') acting.hasMetPen = true;
    // Moving the view is still possible while somebody chooses.
    if (button === 0) this.#plans.giveUp();
    acting.chosenPart = null;
  }

  /** A press means what is below it right now. A slide still comes into sight afterwards. */
  #stay(): void {
    const { board, viewport } = this.#acting;
    if ((board.settings.slide ?? null) === null) viewport.camera.halt();
  }

  /** A finger ends the writing only once it does something. */
  #respond(effects: readonly Effect[], isTap = false): void {
    if (this.#mayEndWriting && (isTap || effects.length > 0)) {
      this.#mayEndWriting = false;
      this.#acting.stopWriting();
    }
    this.#perform(effects);
  }

  #perform(effects: readonly Effect[]): void {
    this.#effects.perform(effects);
  }

  #afterInput(): void {
    const { viewport, gestures, board } = this.#acting;
    viewport.camera.isHeld = gestures.name === 'pan';
    this.#pointing.showCursor();
    board.changed();
  }

  get #begin(): Begin {
    const { handHeld, tool, makesRoom, isReadOnly } = this.#acting;
    if (handHeld || tool === 'hand') return handTool;
    if (makesRoom) return roomTool;
    if (tool === 'comment') return commentTool;
    if (tool === 'laser') return laserTool;
    if (tool === 'eraser' && !isReadOnly) return eraser;
    return this.#beginOfTemplate;
  }

  get #beginOfTemplate(): Begin {
    const { template } = this.#acting;
    if (template?.kind === 'stroke') return drawStroke(template);
    return template === null ? selectTool : place(startingSmall(template));
  }

  /** Returns whether the view follows a pointer that rests near the edge. */
  panAtEdge(elapsed: number): boolean {
    const { lastInput: input, gestures, viewport } = this.#acting;
    if (input === null || !gestures.pansWith(input)) return false;
    const { width, height } = viewport.camera.size;
    const by = {
      x: edgeSpeed(input.at.x, width) * elapsed,
      y: edgeSpeed(input.at.y, height) * elapsed,
    };
    if (by.x === 0 && by.y === 0) return false;
    viewport.camera.pan(by);
    // The pointer rests, but the board below it has moved.
    const repeated = { ...input, type: 'move' } as const;
    this.#perform(gestures.handle(repeated, this.#begin, this.#pointing.context));
    return true;
  }
}

/** How fast the view follows a pointer near an edge, in CSS pixels per millisecond. */
function edgeSpeed(position: number, length: number): number {
  const before = clamp(1 - position / EDGE, 0, 1);
  const after = clamp(1 - (length - position) / EDGE, 0, 1);
  return (before - after) * FASTEST_EDGE_PAN;
}
