import type { PointerRoot } from './pointer-events.ts';
import {
  captionsOf,
  propsOf,
  type BoardObject,
  type ConnectorEnd,
  type DocumentView,
  type Id,
  type ObjectKind,
  type Operation,
  type OwnText,
  type Point,
  type Rect,
} from '@zukumi/model';
import type {
  LineName,
  EngineOptions,
  EngineSettings,
  Intent,
  ObjectTemplate,
  Tool,
  ToolKind,
} from '../contract.ts';
import { rounded, type Size } from '../geometry.ts';
import { type Apart, openDocument, OpenScene, type SceneView } from '../scene/open-scene.ts';
import type { Scene } from '../scene/scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import type { Guide } from '../snapping/snap.ts';
import { GestureRunner } from '../tools/gesture-runner.ts';
import type { ConnectorEndGrip, LineGrip, PointerInput, Scalable } from '../tools/tool.ts';
import type { ChosenCaption } from './captions.ts';
import type { ChosenEnd } from './connector-ends.ts';
import type { Hand } from './hand.ts';
import { withoutSnapping, type BoardSnapping } from './late-snapping.ts';
import type { LaterPart } from './later-part.ts';
import type { ChosenLine } from './chosen-lines.ts';
import type { ChosenPoint } from './line-points.ts';
import type { LaterWork } from './load-later-work.ts';
import type { Previews } from './previews.ts';
import { onlyMoved, withHolders } from './saving.ts';
import { SelectionSummary } from './selection-summary.ts';
import type { Selection } from './selection.ts';
import type { Viewport } from './viewport.ts';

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
  setDraft: (object: BoardObject) => void;
  freePlace: (size: Size, kind?: ObjectKind) => Point;
  reveal: (object: Id) => void;
  showFocus: () => void;
  changed: () => void;
  /** The person draws there with the laser pointer. */
  point: (places: readonly Point[]) => void;
  /** The selection may be another one. A key or a click can follow before the next picture and has to find what it is for. */
  settled: () => void;
}

/** What everything a person does shares: the tool, what is held down, and the way to the document. */
export class Acting {
  tool: Tool = 'select';
  toolKept = false;
  /** The object under the pointer. */
  hovered: Id | null = null;
  /** CSS pixels, null if the pointer is somewhere else. */
  hoverPoint: Point | null = null;
  /** The table at the pointer, whose rows and columns can be taken without selecting it. */
  tableBelow: Id | null = null;
  /** On the board, while somebody draws a rectangle to select what is in it. */
  marquee: Rect | null = null;
  /** The object the pointer is at or close to, if connectors can begin there. */
  approached: Id | null = null;
  /** Since when its points have been where they are. */
  approachedAt = 0;
  /** The end of a connector as a person leads it right now. */
  led: ConnectorEnd | null = null;
  /** What of a connector or a table the keyboard moves. */
  chosenPart: ChosenEnd | ChosenPoint | ChosenCaption | ChosenLine | null = null;
  /** The line of a table that a press would drag, or that is being dragged. */
  lineBelow: { readonly object: Id; readonly grip: LineGrip } | null = null;
  /** What a figure in the hand would be dropped on. */
  aimedAt: Id | null = null;
  isSnappingOff = false;
  /** Lines that show why something has snapped. */
  guides: readonly Guide[] = [];
  multiSelect = false;
  picks = false;
  handHeld = false;
  roomHeld = false;
  /** A pen has touched the board since somebody chose the tool. */
  hasMetPen = false;
  lastInput: PointerInput | null = null;
  readonly gestures = new GestureRunner();
  readonly root: PointerRoot;
  readonly board: Surroundings;
  readonly scene: Scene;
  /** Without what only this person sees. */
  readonly open: OpenScene;
  readonly viewport: Viewport;
  readonly selection: Selection;
  readonly hand: Hand;
  readonly previews: Previews;
  readonly selected: SelectionSummary;
  readonly laterWork: LaterPart<LaterWork>;
  readonly #options: Pick<EngineOptions, 'newId' | 'onIntent'>;
  #snapping: BoardSnapping | null = null;

  constructor(
    root: PointerRoot,
    options: Pick<EngineOptions, 'newId' | 'onIntent'>,
    things: Things,
    board: Surroundings,
  ) {
    const { scene, viewport, selection, hand, previews } = things;
    this.root = root;
    this.#options = options;
    this.board = board;
    this.scene = scene;
    this.viewport = viewport;
    this.selection = selection;
    this.hand = hand;
    this.previews = previews;
    this.laterWork = things.laterWork;
    this.selected = new SelectionSummary(scene, selection);
    this.open = new OpenScene(scene, () => this.apart);
  }

  /** Fingers then only move the view. A hand would leave marks with a tool that draws or wipes. */
  get penInUse(): boolean {
    if (this.hasMetPen && (this.tool === 'stroke' || this.tool === 'eraser')) return true;
    return this.lastInput !== null && this.gestures.isPenInUse(this.lastInput.time);
  }

  /** Lines things up with their neighbours and the grid. */
  get snapping(): BoardSnapping {
    const { ready } = this.laterWork;
    if (ready === null) return withoutSnapping;
    const sceneFor = (ids: readonly Id[], kind?: ObjectKind): SceneView => this.sceneFor(ids, kind);
    const { viewport, hand, previews } = this;
    this.#snapping ??= new ready.Neighbourhood({ sceneFor, viewport, hand, previews }, this.board);
    return this.#snapping;
  }

  get apart(): Apart | null {
    return this.board.settings.apart ?? null;
  }

  get isReadOnly(): boolean {
    return this.board.settings.readOnly;
  }

  /** Whether only this person sees a new note. */
  get hidesNotes(): boolean {
    return this.apart?.takesNotes === true;
  }

  areApart(ids: readonly Id[]): boolean {
    const { apart } = this;
    return apart !== null && ids.length > 0 && ids.every((id) => apart.has(id));
  }

  /** What a change of the objects, or a new one of the kind, may depend on. */
  sceneFor(ids: readonly Id[], kind?: ObjectKind): SceneView {
    const isOwn = kind === 'note' && this.hidesNotes;
    return isOwn || this.areApart(ids) ? this.scene : this.open;
  }

  /** For changes whose size follows from everything that is there. */
  get openDocument(): DocumentView {
    return openDocument(this.board.document, this.apart);
  }

  /** What the chosen tool creates, null if it creates nothing. */
  get template(): ObjectTemplate | null {
    const { templates, readOnly } = this.board.settings;
    const { tool } = this;
    return readOnly || !creates(tool) ? null : templates[tool];
  }

  /** Whether the next press makes room, whatever the tool while the key for it is held. */
  get makesRoom(): boolean {
    const isWanted = this.tool === 'room' || this.roomHeld;
    return isWanted && !this.handHeld && !this.isReadOnly;
  }

  /** Without snapping, things are also laid down without any effect on others. */
  get keepsApart(): boolean {
    return this.lastInput?.exact === true;
  }

  get mayReshape(): boolean {
    return this.tool === 'select' && !this.isReadOnly && this.board.writing === null;
  }

  /** The one selected object, null for none or several. */
  get onlySelected(): Id | null {
    const [only, second] = this.selection.ids;
    return second === undefined ? (only ?? null) : null;
  }

  /** The one selected object that can be resized right now. */
  get resizable(): SceneObject | null {
    const alone = this.#alone;
    return alone === null || this.scene.isFixed(alone.object) ? null : alone;
  }

  /** The one selected object whose texts can be changed right now. */
  get #writable(): SceneObject | null {
    const alone = this.#alone;
    return alone === null || this.scene.isTextFixed(alone.object) ? null : alone;
  }

  get #alone(): SceneObject | null {
    const only = this.mayReshape ? this.onlySelected : null;
    return only === null ? null : (this.scene.get(only) ?? null);
  }

  /** Several selected objects that can be made larger or smaller together right now. */
  get scalable(): Scalable | null {
    return this.mayReshape ? this.selected.scalable : null;
  }

  /** Selected objects that this person can change. */
  get freeSelected(): SceneObject[] {
    const entries = this.selection.ids.flatMap((id) => this.scene.get(id) ?? []);
    return entries.filter(({ object }) => !this.scene.isFixed(object));
  }

  /** The end that the keyboard moves, as long as its connector is selected alone. */
  get chosenEnd(): ConnectorEndGrip | null {
    const chosen = this.chosenPart;
    if (chosen === null || !('end' in chosen)) return null;
    return this.resizable?.object.id === chosen.object ? chosen.end : null;
  }

  /** The number of the point that the keyboard moves, as long as its connector is selected alone. */
  get chosenPoint(): number | null {
    const chosen = this.chosenPart;
    const connector = this.resizable?.object;
    if (chosen === null || !('point' in chosen) || connector?.id !== chosen.object) return null;
    const count = this.scene.lineGripsOf(connector)?.points.length ?? 0;
    return chosen.point < count ? chosen.point : null;
  }

  /** The text that the keyboard moves, as long as its connector is selected alone. */
  get chosenCaption(): string | null {
    const chosen = this.chosenPart;
    const connector = this.resizable?.object;
    if (chosen === null || !('caption' in chosen) || connector?.kind !== 'connector') return null;
    const { object, caption } = chosen;
    const isThere = captionsOf(connector).some(({ field }) => field === caption);
    return connector.id === object && isThere ? caption : null;
  }

  /** The row or column that is meant, as long as its table is selected alone. */
  get chosenLine(): LineName | null {
    const chosen = this.chosenPart;
    const table = this.#writable?.object;
    if (chosen === null || !('line' in chosen) || table?.kind !== 'table') return null;
    const isThere = table.id === chosen.object && Boolean(propsOf(table)[chosen.line]);
    return isThere ? chosen.line : null;
  }

  /** Whether keys mean only a part of the selected object. */
  get hasChosenPart(): boolean {
    const { chosenEnd, chosenPoint, chosenCaption, chosenLine } = this;
    return [chosenEnd, chosenPoint, chosenCaption, chosenLine].some((part) => part !== null);
  }

  /** Whether somebody else has removed the part of the selected object that keys were to mean. */
  get hasLostPart(): boolean {
    const { chosenPart } = this;
    if (chosenPart === null || this.hasChosenPart) return false;
    return this.#writable?.object.id === chosenPart.object;
  }

  /** How far the hand has moved, as it is shown and saved. */
  get carriedBy(): Point {
    const { offset } = this.hand;
    const onPixels = this.viewport.snap(offset);
    const { grid = null } = this.board.settings;
    const isOnGrid = grid !== null && !this.isSnappingOff;
    // What lines up with a neighbour or the grid lies exactly there.
    const isLinedUp = (axis: 'x' | 'y'): boolean =>
      isOnGrid || this.guides.some((guide) => guide.axis === axis);
    return {
      x: isLinedUp('x') ? rounded(offset.x) : onPixels.x,
      y: isLinedUp('y') ? rounded(offset.y) : onPixels.y,
    };
  }

  /** Without what is locked or protected, or holds something protected. */
  movable(ids: readonly Id[]): Id[] {
    return ids.filter((id) => {
      const entry = this.scene.get(id);
      return entry !== undefined && !this.scene.isAnchored(entry.object);
    });
  }

  rectOf(id: Id): Rect | null {
    return this.scene.get(id)?.rect ?? null;
  }

  heightOf(id: Id): number | undefined {
    return this.scene.get(id)?.box.height;
  }

  /** The scene still shows the object as it was, and texts break differently in another width. */
  #heightAfter(id: Id, after: BoardObject | undefined): number | undefined {
    if (after === undefined) return this.heightOf(id);
    const shown = this.scene.get(id);
    return shown !== undefined && onlyMoved(shown.object, after)
      ? shown.box.height
      : this.scene.sizeOf(after).height;
  }

  newId(): Id {
    return this.#options.newId();
  }

  emit(intent: Intent): void {
    this.#options.onIntent(intent);
  }

  commit(
    operations: readonly Operation[],
    select: readonly Id[],
    texts: readonly OwnText[] = [],
  ): void {
    const completed = withHolders(operations, this.board.document, (id, after) =>
      this.#heightAfter(id, after),
    );
    this.save(completed, select, texts);
  }

  /** As it is, for changes that leave everything in its frame. */
  save(
    operations: readonly Operation[],
    select: readonly Id[],
    texts: readonly OwnText[] = [],
  ): void {
    this.emit({
      type: 'commit',
      operations: [...operations],
      select: [...select],
      ...(texts.length > 0 && { texts }),
    });
  }

  /** Changes of what is selected, if there are any. */
  commitSome(operations: readonly Operation[]): void {
    if (operations.length > 0) this.commit(operations, this.selection.ids);
  }

  /** What a gesture has only shown until now. */
  saveReshaped(): void {
    this.commitSome(this.previews.finishReshape());
  }

  withLaterWork(act: (work: LaterWork) => void): void {
    this.laterWork.use((work) => {
      act(work);
      this.board.changed();
    });
  }

  /** Back to selecting, unless the person wants to go on with the tool. */
  putToolAway(): void {
    if (!this.toolKept) this.tool = 'select';
  }

  stopWriting(): void {
    if (this.board.writing !== null) this.emit({ type: 'stop_writing' });
  }

  openMenu(at: Point | null): void {
    const { width, height } = this.viewport.camera.size;
    const bounds = this.board.selectionBounds;
    const atSelection = bounds === null ? null : { x: bounds.x, y: bounds.y + bounds.height };
    this.emit({
      type: 'menu',
      at: at ?? atSelection ?? { x: width / 2, y: height / 2 },
      objects: [...this.selection.ids],
    });
  }
}

const NOT_CREATING: ReadonlySet<Tool> = new Set([
  'select',
  'hand',
  'comment',
  'eraser',
  'room',
  'laser',
]);

export function creates(tool: Tool): tool is ToolKind {
  return !NOT_CREATING.has(tool);
}
