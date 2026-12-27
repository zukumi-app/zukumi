import {
  compareInStack,
  connectorEnds,
  cornersOf,
  holdersOfUnchangeable,
  isAssignable,
  isInTurnedRect,
  isVeiled,
  kinds,
  layerOrder,
  movedBy,
  objectSize,
  outerRectOf,
  propsOf,
  type BoardObject,
  type Contact,
  type DocumentView,
  type Id,
  type ObjectOf,
  type PaperColor,
  type Point,
  type Rect,
  type RichText,
  type TurnedRect,
} from '@zukumi/model';
import { RouteKeeper } from '../connectors/route-keeper.ts';
import {
  bendPoint,
  bendTowards,
  isSameLine,
  routeConnector,
  type RouteInput,
} from '../connectors/route.ts';
import { courseOf } from '../connectors/way.ts';
import {
  boundsOf,
  centerOf,
  contains,
  grow,
  intersects,
  isSameRect,
  type Matrix,
  type Size,
  moved,
  placedAt,
  rectBetween,
  transformed,
  union,
  untransformed,
} from '../geometry.ts';
import type { DrawGroup, DrawItem, LaidOutText } from '../kinds/draw-item.ts';
import { canConnect } from '../kinds/connecting.ts';
import { captionsOn, type PlacedCaption } from '../kinds/connector.ts';
import { holdsAnything } from '../kinds/holding.ts';
import { viewOf } from '../kinds/index.ts';
import type {
  CaptionTools,
  HitPart,
  Placement,
  SizeOf,
  TextPlace,
  Way,
} from '../kinds/kind-view.ts';
import { areLaterPartsHere, isLaterKind, later, needsLaterParts } from '../later/index.ts';
import { movedGroup } from '../kinds/moved-group.ts';
import { rectanglePath } from '../kinds/paths.ts';
import type { Topic } from '../mindmap/tree.ts';
import { Obstacles } from './obstacles.ts';
import { titleScaleAt } from './title-scale.ts';
import {
  checkAt,
  type CheckHit,
  hasItalic,
  layoutText,
  type ParagraphRange,
  plainParagraph,
  type SplitWord,
  type StyledParagraph,
  styledParagraphs,
  type TextMeasure,
} from '../text/index.ts';

export interface TextTools {
  readonly measure: TextMeasure;
  readonly splitWord: SplitWord;
  /** Told whenever a text contains italic letters, whose font may not be there yet. */
  readonly onItalic?: () => void;
}

interface KnownText {
  /** What it was laid out for. As long as both are the same, the text is as well. */
  readonly object: BoardObject;
  readonly titleScale: number;
  readonly key: string;
  readonly laidOut: LaidOutText;
}

/** One object with everything derived from it. */
export interface SceneObject {
  readonly object: BoardObject;
  /** Smallest upright rectangle around it on the board. */
  readonly rect: Rect;
  /** The same around everything that is drawn, like a title next to the object. */
  readonly extent: Rect;
  /** Its place before turning, and its angle. */
  readonly box: TurnedRect;
  /** From its own coordinates to those of the board. */
  readonly matrix: Matrix;
  readonly way: Way;
  readonly texts: Map<string, KnownText>;
  /** Null until it is needed. */
  group: DrawGroup | null;
  /** Whether the group contains all texts already. */
  isLaidOut: boolean;
  /** Place among all layers, as long as nobody changes the order. */
  layer: number;
}

type Connector = ObjectOf<'connector'>;
type EndName = 'start' | 'end';

/** Obstacles further away from a connector do not change its way. */
const OBSTACLE_REACH = 200;
/** Say where an object lies, and nothing about how it looks. */
const placeProps: ReadonlySet<string> = new Set([
  ...['x', 'y', 'order', 'parent', 'groups'],
  // Of connectors. How they look follows from the way in between.
  ...['start', 'end'],
]);
/** Board units. Nobody can see that a way deviates by less. */
const SAME_WAY = 1e-3;
const NO_WAY: Way = [];
/** No text is wider than this. */
const ENDLESS = 1_000_000;
const NO_SIZE: Size = { width: 0, height: 0 };
const NOTHING_LAID_OUT: SizeOf = () => NO_SIZE;
const ON_THE_BOARD: Matrix = [1, 0, 0, 1, 0, 0];
const NOWHERE: Point = { x: 0, y: 0 };

interface PlaceFromOthers extends Point {
  /** What else is different from the object itself, for example its size. */
  readonly props: Readonly<Record<string, unknown>>;
  /** From a topic to the one it belongs to. */
  readonly way: Way;
}

export interface WritingText {
  readonly object: Id;
  readonly field: string;
  readonly content: RichText;
}

/**
 * What the board shows, derived from the document. Objects are derived anew only if they change,
 * and texts are laid out only where someone looks.
 */
export class Scene {
  /** Rises with every visible change. */
  revision = 0;
  readonly #objects = new Map<Id, SceneObject>();
  readonly #overrides = new Map<Id, BoardObject>();
  readonly #onError: (error: unknown) => void;
  readonly #connectors = new Set<Id>();
  readonly #routes = new RouteKeeper();
  /** Null once one of them has changed its place. */
  #obstacles: Obstacles | null = null;
  /** What holds something the person may not change. Null once anything has changed. */
  #anchors: ReadonlySet<Id> | null = null;
  #view: DocumentView | null = null;
  #layers: SceneObject[] | null = null;
  #members: ReadonlyMap<Id, readonly Id[]> | null = null;
  #tools: TextTools | null = null;
  #writing: WritingText | null = null;
  /** Cards by their kanban, notes by their stack, and topics by the one they belong to. */
  readonly #followers = new Map<Id, Set<Id>>();
  readonly #leaders = new Map<Id, Id>();
  /** Where a kanban, a stack or a mind map puts its objects, whatever their own place says. */
  readonly #places = new Map<Id, PlaceFromOthers>();
  /** Topics that a collapsed one hides, and all but the top note of a closed stack. */
  readonly #folded = new Set<Id>();
  /** How many topics each collapsed one hides. */
  readonly #hiddenTopics = new Map<Id, number>();
  /** Colours of the notes in each stack, from the top one down. */
  readonly #papers = new Map<Id, readonly PaperColor[]>();
  /** What the cards in a kanban need. */
  readonly #heights = new Map<Id, number>();
  #captionTools: CaptionTools = { language: 'en', personName: () => null };
  #captions = new WeakMap<BoardObject, Readonly<Record<string, string>>>();
  #titleScale = 1;
  #mayProtect = false;
  readonly #onMissing: () => void;
  readonly #isApart: (id: Id) => boolean;
  /** What only this person sees, as of its last change. Nothing else lies or runs differently because of it. */
  readonly #apart = new Set<Id>();
  /** Objects whose kind is still loading. They appear with it. */
  readonly #missing = new Set<Id>();

  constructor(
    onError: (error: unknown) => void,
    onMissing: () => void = () => undefined,
    isApart: (id: Id) => boolean = () => false,
  ) {
    this.#onError = onError;
    this.#onMissing = onMissing;
    this.#isApart = isApart;
  }

  /** To be refreshed once the kinds are there, with the notes that lie in a stack among them. */
  takeMissing(): ReadonlySet<Id> {
    const held = [...(this.#view?.ids() ?? [])].filter((id) =>
      this.#missing.has(this.#view?.get(id)?.props.parent ?? ''),
    );
    const missing = new Set([...this.#missing, ...held]);
    this.#missing.clear();
    // Until now, some objects could not say what stands on them.
    this.#captions = new WeakMap();
    return missing;
  }

  /** Whether the person may change protected objects. */
  setMayProtect(mayProtect: boolean): void {
    if (mayProtect === this.#mayProtect) return;
    this.#mayProtect = mayProtect;
    this.#anchors = null;
    this.revision += 1;
  }

  /**
   * Whether the person may not change the object at all. The server refuses it as well, for a frame
   * with hidden contents to everybody.
   */
  isProtected(object: BoardObject): boolean {
    return isVeiled(object) || (object.props.protected && !this.#mayProtect);
  }

  /** Whether the object stays as it is, because somebody has locked or protected it. */
  isFixed(object: BoardObject): boolean {
    return object.props.locked || this.isProtected(object);
  }

  /**
   * Whether the object keeps its place, because it is fixed or holds something the person may not
   * change. Everything else about it can still be changed.
   */
  isAnchored(object: BoardObject): boolean {
    if (this.isFixed(object)) return true;
    if (this.#view === null) return false;
    this.#anchors ??= holdersOfUnchangeable(this.#view, this.#mayProtect);
    return this.#anchors.has(object.id);
  }

  /**
   * The font size on the board that a note takes by itself, whatever it has agreed on with others.
   * Null without text, or before the font is there.
   */
  naturalFontSize(note: ObjectOf<'note'> & BoardObject): number | null {
    const content = note.texts.text?.content;
    const paragraphs = content === undefined ? [] : styledParagraphs(content);
    if (this.#tools === null || paragraphs.every(({ text }) => text === '')) return null;
    const free = { ...note, props: { ...note.props, fontSizeLimit: null } };
    const place = viewOf(free).textBox(free, 'text', NO_WAY, NOTHING_LAID_OUT);
    return layOutText(paragraphs, place, this.#tools).layout.fontSize * note.props.scale;
  }

  /** Without tools, for example before the font is there, objects appear without text. */
  setTextTools(tools: TextTools | null): void {
    this.#tools = tools;
    const ids = [...this.#objects.keys(), ...this.#folded];
    this.#objects.clear();
    this.#obstacles = null;
    this.#refresh(ids);
  }

  /** What texts depend on that are not written by people, for example a date. */
  setCaptionTools(tools: CaptionTools): void {
    this.#captionTools = tools;
    this.#captions = new WeakMap();
    const ids = [...this.#objects.values()].flatMap(({ object }) =>
      hasCaptions(object) ? object.id : [],
    );
    if (ids.length > 0) this.#refresh(ids);
  }

  /** For objects whose other texts have changed without a change to the objects. */
  refreshCaptions(ids: readonly Id[]): void {
    const entries = ids.flatMap((id) => this.#objects.get(id) ?? []);
    for (const { object } of entries) this.#captions.delete(object);
    if (entries.length > 0) this.#refresh(entries.map(({ object }) => object.id));
  }

  load(view: DocumentView): void {
    this.#view = view;
    this.#objects.clear();
    this.#obstacles = null;
    this.#connectors.clear();
    for (const known of [this.#followers, this.#leaders, this.#places, this.#folded]) known.clear();
    for (const known of [this.#hiddenTopics, this.#heights, this.#papers]) known.clear();
    this.#refresh([...view.ids(), ...this.#overrides.keys()]);
  }

  refresh(ids: Iterable<Id>): void {
    this.#refresh(ids);
  }

  /** Shows an object differently from the document, or one that is not in it. */
  override(id: Id, object: BoardObject | null): void {
    if (object === null) this.#overrides.delete(id);
    else this.#overrides.set(id, object);
    this.#refresh([id]);
  }

  /** The same for several at once, which only looks for the ways of connectors once. */
  overrideAll(objects: readonly BoardObject[]): void {
    for (const object of objects) this.#overrides.set(object.id, object);
    this.#refresh(objects.map(({ id }) => id));
  }

  /** A field someone writes in is not drawn, but counts for the size of the object. */
  setWriting(writing: WritingText | null): void {
    const affected = [this.#writing?.object, writing?.object];
    this.#writing = writing;
    this.#refresh(affected.filter((id) => id !== undefined));
  }

  /** Titles of frames and lanes grow when the board gets small. */
  setZoom(zoom: number): void {
    const titleScale = titleScaleAt(zoom);
    if (titleScale === this.#titleScale) return;
    this.#titleScale = titleScale;
    const holders = [...this.#objects.values()].filter(({ object }) => holdsAnything(object));
    if (holders.length > 0) this.#refresh(holders.map(({ object }) => object.id));
  }

  get(id: Id): SceneObject | undefined {
    return this.#objects.get(id);
  }

  /** The object, or what stands for it while it is hidden: its closed stack or a collapsed topic. */
  shownFor(id: Id): SceneObject | undefined {
    const seen = new Set<Id>();
    for (let next: Id | undefined = id; next !== undefined && !seen.has(next);) {
      const entry = this.#objects.get(next);
      if (entry !== undefined) return entry;
      seen.add(next);
      next = this.#leaders.get(next);
    }
    return undefined;
  }

  /** From bottom to top. */
  get layers(): readonly SceneObject[] {
    if (this.#layers === null) {
      const ordered = layerOrder([...this.#objects.values()].map(({ object }) => object));
      this.#layers = ordered.flatMap(({ id }) => this.#objects.get(id) ?? []);
      this.#layers.forEach((entry, layer) => {
        entry.layer = layer;
      });
    }
    return this.#layers;
  }

  /** All objects of a group, also of the groups within it. */
  membersOf(group: Id): readonly Id[] {
    this.#members ??= membersByGroup(this.layers);
    return this.#members.get(group) ?? [];
  }

  within(area: Rect): SceneObject[] {
    return this.layers.filter(({ extent }) => intersects(extent, area));
  }

  /** The top note of a closed stack stands for the stack. */
  objectAt(point: Point, tolerance: number): SceneObject | null {
    const found = this.layers.findLast((entry) => this.#hit(entry, point, tolerance) !== null);
    return found === undefined ? null : (this.closedStackOf(found.object) ?? found);
  }

  /** The topmost object of these kinds around a point, no matter what lies on it or in it. */
  objectAround(point: Point, isWanted: (object: BoardObject) => boolean): SceneObject | null {
    return topmostAround(
      point,
      this.layers.filter(({ object }) => isWanted(object)),
    );
  }

  /** The closed stack that shows this note on top. Nobody can take the note out of it by itself. */
  closedStackOf({ id, kind, props }: BoardObject): SceneObject | null {
    if (kind !== 'note' || props.parent === null || this.#apart.has(id)) return null;
    const holder = this.#objects.get(props.parent);
    return holder?.object.kind === 'stack' && holder.object.props.fan === 'closed' ? holder : null;
  }

  /** From bottom to top, without notes that a closed stack stands for. */
  get selectable(): readonly SceneObject[] {
    return this.layers.filter(({ object }) => this.closedStackOf(object) === null);
  }

  /** The notes of a stack, the top one first. They are as they were saved. */
  notesIn(stack: Id): ObjectOf<'note'>[] {
    const notes = [...(this.#followers.get(stack) ?? [])].flatMap((id) => {
      const note = this.#current(id);
      return note?.kind === 'note' ? note : [];
    });
    return notes.sort(compareInStack);
  }

  /** The cards of a kanban board in no particular order. */
  cardsIn(kanban: Id): ObjectOf<'card'>[] {
    return [...(this.#followers.get(kanban) ?? [])].flatMap((id) => {
      const card = this.#current(id);
      return card?.kind === 'card' ? card : [];
    });
  }

  /** How much room the texts of an object take. */
  sizesOf({ object, texts }: SceneObject): SizeOf {
    return this.#sizesOf(object, texts);
  }

  /** How wide a text would be if no line had to break, 0 without one. */
  wholeWidthOf(object: BoardObject, field: string): number {
    const content = object.texts[field]?.content;
    if (content === undefined || this.#tools === null) return 0;
    const place = viewOf(object).textBox(object, field, NO_WAY, NOTHING_LAID_OUT, this.#titleScale);
    const endless = { ...place, width: ENDLESS };
    return layOutText(styledParagraphs(content), endless, this.#tools).layout.width;
  }

  /** The text field a person means by a point on the object, null if there is no special one. */
  fieldAt(entry: SceneObject, point: Point): string | null {
    return this.#hit(entry, point, 0)?.field ?? null;
  }

  #hit(entry: SceneObject, point: Point, tolerance: number): HitPart | null {
    const { object, extent, box, matrix, way } = entry;
    if (!contains(grow(extent, tolerance), point)) return null;
    const own = untransformed(matrix, point);
    const placement = this.#placementOf(object, box, way, entry.texts);
    return viewOf(object).hit(object, own, tolerance, placement);
  }

  contentBounds(): Rect | null {
    return union(this.layers.map(({ extent }) => extent));
  }

  /** The drawing of an object, without texts that are not laid out yet. */
  groupOf(entry: SceneObject): DrawGroup {
    entry.group ??= this.#draw(entry, false);
    return entry.group;
  }

  /** Lays out the texts of an object. Returns whether that was still to be done. */
  layOut(entry: SceneObject): boolean {
    if (entry.isLaidOut || this.#tools === null) return false;
    this.#layOutAll(entry);
    entry.isLaidOut = true;
    entry.group = null;
    this.revision += 1;
    return true;
  }

  /** Whether an object shows only a part of its text. */
  hidesText(entry: SceneObject): boolean {
    if (viewOf(entry.object).measure !== undefined) return false;
    this.layOut(entry);
    return [...entry.texts.values()].some(({ laidOut }) => laidOut.layout.overflows);
  }

  /** The object grown to its whole text. */
  expandedGroupOf(entry: SceneObject): DrawGroup {
    return this.#draw(entry, true);
  }

  /** The drawing of an object that is not on the board, with all its texts. */
  drawingOf(object: BoardObject): DrawGroup {
    const entry = this.#derive(object, undefined);
    this.#layOutAll(entry);
    return this.#draw(entry, false);
  }

  /** How large an object would be, also one that is not on the board. */
  sizeOf(object: BoardObject): { readonly width: number; readonly height: number } {
    return this.#sizeOf(object, new Map());
  }

  #layOutAll({ object, texts, way }: SceneObject): void {
    this.#attempt(() => {
      const fields = new Set([
        ...Object.keys(object.texts),
        ...Object.keys(this.#captionsOf(object)),
      ]);
      // Some follow from properties, or from where the pointer is, and are gone with them.
      for (const known of texts.keys()) if (!fields.has(known)) texts.delete(known);
      for (const field of fields) this.#textOf(object, field, texts, way);
    }, undefined);
  }

  /** Reports a mistake with one object, so that all others can still be seen. */
  #attempt<Result>(act: () => Result, otherwise: Result): Result {
    try {
      return act();
    } catch (error) {
      this.#onError(error);
      return otherwise;
    }
  }

  /**
   * Searches ways around obstacles for some milliseconds. Until then such connectors run straight.
   * Returns whether some are left.
   */
  route(budget: number): boolean {
    if (this.#routes.isWaiting) {
      for (const id of this.#routes.work(budget)) this.#put(id);
      this.revision += 1;
    }
    return this.#routes.isWaiting;
  }

  /**
   * Connectors as they run while objects are on their way. They show the final way at once, because
   * a person lays things down where they look right.
   */
  shiftedGroupsOf(connectors: readonly SceneObject[], shiftOf: (id: Id) => Point): DrawGroup[] {
    return connectors.map((entry) => {
      const { object } = entry;
      if (object.kind !== 'connector' || this.#isAtRest(object, shiftOf)) {
        return this.groupOf(entry);
      }
      const way = routeConnector(this.#routeInput(object, shiftOf));
      const extent = this.#extentOf(object, { ...entry, way });
      return this.#draw({ ...entry, way, rect: boundsOf(way) ?? entry.rect, extent }, false);
    });
  }

  /** Whether neither a connector nor what it is at moves. */
  #isAtRest(connector: Connector, shiftOf: (id: Id) => Point): boolean {
    return [connector.id, ...targetsOf(connector)].every((id) => {
      const { x, y } = shiftOf(id);
      return x === 0 && y === 0;
    });
  }

  /** Where a connector is taken to bend it, null if it always runs straight. */
  bendPointOf(object: BoardObject): Point | null {
    if (object.kind !== 'connector' || object.props.route === 'straight') return null;
    return bendPoint(this.#routeInput(object));
  }

  /** The middle of a connector, as large as a text that stands there. */
  middleOf(connector: SceneObject): Rect {
    const course = courseOf(connector.way);
    const middle = course.at(course.length / 2);
    const covering = this.captionsOf(connector).find(({ box }) => isInTurnedRect(box, middle));
    return covering === undefined ? { ...middle, ...NO_SIZE } : outerRectOf(covering.box);
  }

  /** What is written on a connector, and where. Nothing for all other kinds. */
  captionsOf(entry: SceneObject): PlacedCaption[] {
    const { object, way } = entry;
    return object.kind === 'connector' ? captionsOn(object, way, this.sizesOf(entry)) : [];
  }

  /** How far a connector has to be bent so that its middle comes to a point. */
  bendTowards(connector: Connector, point: Point): number {
    return bendTowards(this.#routeInput(connector), point);
  }

  /** All connectors that run differently when the objects move: those among them and at them. */
  connectorsWith(ids: ReadonlySet<Id>): SceneObject[] {
    return [...this.#connectors].flatMap((id) => {
      const entry = this.#objects.get(id);
      const moves = ids.has(id) || targetsOf(entry?.object).some((target) => ids.has(target));
      return entry !== undefined && moves ? entry : [];
    });
  }

  /**
   * Connectors that lie on the same line all the way, also in the other direction. From top to
   * bottom, with the given one among them. Nothing for all other kinds.
   */
  onSameLine(id: Id): Id[] {
    const line = this.#objects.get(id);
    if (line?.object.kind !== 'connector') return [];
    return this.layers
      .filter(({ object, way }) => object.kind === 'connector' && isSameLine(way, line.way))
      .map(({ object }) => object.id)
      .reverse();
  }

  /** All connectors with an end at one of the objects. */
  connectorsAt(ids: ReadonlySet<Id>): SceneObject[] {
    return [...this.#connectors].flatMap((id) => {
      const entry = this.#objects.get(id);
      return entry !== undefined && targetsOf(entry.object).some((target) => ids.has(target))
        ? entry
        : [];
    });
  }

  /**
   * Where characters of an object stand, in its own coordinates and turned in degrees around the
   * middle. Empty if they are not visible.
   */
  placesOf(
    entry: SceneObject,
    field: string,
    range: ParagraphRange,
  ): (Rect & { readonly rotation: number })[] {
    const text = this.#textOf(entry.object, field, entry.texts, entry.way);
    if (text === null || this.#tools === null) return [];
    const place = viewOf(entry.object).textBox(
      entry.object,
      field,
      entry.way,
      this.sizesOf(entry),
      this.#titleScale,
    );
    const { height, scale } = place;
    const matrix = matrixOfText(place);
    return later()
      .rangeRects(text, range, this.#tools.measure)
      .filter(({ y }) => height === null || y < height)
      .map((rect) => {
        const [ownWidth, ownHeight] = [rect.width * scale, rect.height * scale];
        const { x, y } = centerOf(rect);
        const middle = transformed(matrix, { x: x * scale, y: y * scale });
        return {
          x: middle.x - ownWidth / 2,
          y: middle.y - ownHeight / 2,
          width: ownWidth,
          height: ownHeight,
          rotation: ((place.turn ?? 0) * 180) / Math.PI,
        };
      });
  }

  /**
   * The item of a check list whose box lies at a point of the board. Letters smaller than the given
   * size on the board cannot be read, so nobody ticks them.
   */
  checkAt(
    entry: SceneObject,
    point: Point,
    smallest: number,
  ): (CheckHit & { readonly field: string; readonly paragraphs: number }) | null {
    const { object, matrix, way, texts } = entry;
    const own = untransformed(matrix, point);
    for (const [field, { laidOut, object: drawn }] of texts) {
      const paragraphs = object.texts[field]?.content.content.length ?? 0;
      // What is seen no longer tells which item is which.
      if (drawn.texts[field]?.content.content.length !== paragraphs) continue;
      const place = viewOf(object).textBox(
        object,
        field,
        way,
        this.sizesOf(entry),
        this.#titleScale,
      );
      const { height, scale } = place;
      const within = untransformed(matrixOfText(place), own);
      const at = { x: within.x / scale, y: within.y / scale };
      const isShown = height === null || (at.y >= 0 && at.y < height);
      if (!isShown || laidOut.layout.fontSize * scale < smallest) continue;
      const hit = checkAt(laidOut.layout, laidOut.boxWidth, at);
      if (hit !== null) return { ...hit, field, paragraphs };
    }
    return null;
  }

  /**
   * Whether the name of the person in charge stands at a point of the board. As with check lists,
   * nobody means a name that is too small to read.
   */
  hasAssigneeAt(entry: SceneObject, point: Point, smallest: number): boolean {
    const { object, matrix, texts } = entry;
    const name = texts.get('assignee')?.laidOut;
    const view = viewOf(object);
    if (name === undefined || view.assigneePlace === undefined) return false;
    const sizeOf = this.sizesOf(entry);
    const { scale } = view.textBox(object, 'assignee', entry.way, sizeOf);
    if (name.layout.fontSize * scale < smallest) return false;
    const place = view.assigneePlace(object, name, sizeOf);
    return contains(place, untransformed(matrix, point));
  }

  /** Where a text stands and how it breaks, also for a field that is being written in. */
  placeText(
    object: BoardObject,
    field: string,
    content: RichText,
  ): { place: TextPlace; laidOut: LaidOutText } | null {
    if (this.#tools === null) return null;
    const known = this.#objects.get(object.id);
    const sizeOf = this.#sizesOf(object, known?.texts ?? new Map<string, KnownText>());
    const place = viewOf(object).textBox(
      object,
      field,
      known?.way ?? NO_WAY,
      sizeOf,
      this.#titleScale,
    );
    const width = place.growsTo ?? place.width;
    return {
      place,
      laidOut: layOutText(styledParagraphs(content), { ...place, width }, this.#tools),
    };
  }

  #refresh(ids: Iterable<Id>): void {
    this.#members = null;
    this.#anchors = null;
    const changed = new Set(ids);
    // The places before count too: what is gone from there may have been in the way.
    const rects = this.#connectors.size === 0 ? [] : this.#obstacleRects(changed);
    for (const id of changed) this.#setApart(id);
    const connectors = new Set<Id>();
    const holders = new Set<Id>();
    const noteHolder = (id: Id | undefined): void => {
      const holder = id === undefined ? null : this.#holderOf(id);
      if (holder !== null) holders.add(holder);
    };
    // Both the one that has held an object and the one that holds it now have to be arranged.
    for (const id of changed) noteHolder(this.#leaders.get(id));
    for (const id of changed) this.#follow(id);
    for (const id of changed) {
      if (this.#current(id)?.kind === 'connector') connectors.add(id);
      else this.#put(id);
      noteHolder(id);
      if (this.#current(id) === undefined) this.#followers.get(id)?.forEach(noteHolder);
    }
    for (const holder of holders) for (const id of this.#arrange(holder)) changed.add(id);
    for (const id of connectors) this.#connectors.add(id);
    if (this.#connectors.size > 0) {
      rects.push(...this.#obstacleRects(changed));
      for (const { object } of this.connectorsAt(changed)) connectors.add(object.id);
      for (const id of this.#connectorsNear(rects, connectors)) connectors.add(id);
    }
    // Their ends depend on where all other objects lie now.
    for (const id of connectors) this.#put(id);
    this.revision += 1;
  }

  #setApart(id: Id): void {
    const isApart = this.#isApart(id);
    if (isApart === this.#apart.has(id)) return;
    if (isApart) this.#apart.add(id);
    else this.#apart.delete(id);
    this.#obstacles = null;
  }

  #current(id: Id): BoardObject | undefined {
    const object = this.#overrides.get(id) ?? this.#view?.get(id);
    if (object === undefined || areLaterPartsHere() || !needsLaterParts(object)) return object;
    const isFirst = this.#missing.size === 0;
    this.#missing.add(id);
    if (isFirst) this.#onMissing();
    return isLaterKind(object.kind) ? undefined : object;
  }

  /** Remembers on what the place of an object depends. */
  #follow(id: Id): void {
    const object = this.#current(id);
    const leader = object?.kind === 'mindmap_node' ? object.props.branch : this.#arrangerOf(object);
    this.#places.delete(id);
    this.#folded.delete(id);
    const before = this.#leaders.get(id);
    if (before !== undefined) this.#followers.get(before)?.delete(id);
    if (leader === null) {
      this.#leaders.delete(id);
      return;
    }
    this.#leaders.set(id, leader);
    const others = this.#followers.get(leader) ?? new Set<Id>();
    this.#followers.set(leader, others.add(id));
  }

  /** The kanban of a card, or the stack of a note. Frames leave everything where it is. */
  #arrangerOf(object: BoardObject | undefined): Id | null {
    const { parent = null } = object?.props ?? {};
    if (object === undefined || parent === null || this.#apart.has(object.id)) return null;
    const holder = this.#current(parent)?.kind;
    const isArranged =
      (object.kind === 'card' && holder === 'kanban') ||
      (object.kind === 'note' && holder === 'stack');
    return isArranged ? parent : null;
  }

  /** What arranges the object: a kanban, a stack, or the topic in the middle of a mind map. */
  #holderOf(id: Id): Id | null {
    const object = this.#current(id);
    if (object?.kind === 'kanban' || object?.kind === 'stack') return id;
    if (object?.kind !== 'mindmap_node') return this.#arrangerOf(object);
    const seen = new Set([id]);
    for (let root = id; ;) {
      const above = this.#leaders.get(root);
      // Until the server has answered, topics can belong to each other in a circle.
      if (above === undefined || seen.has(above)) return root;
      if (this.#current(above)?.kind !== 'mindmap_node') return root;
      seen.add(above);
      root = above;
    }
  }

  /** All topics that belong to one, over any number of others. */
  topicsBelow(id: Id): ReadonlySet<Id> {
    const found = new Set(this.#followers.get(id));
    // A set also visits what is added on the way.
    for (const each of found) {
      for (const next of this.#followers.get(each) ?? []) if (next !== id) found.add(next);
    }
    return found;
  }

  /** Puts everything in its place that the holder arranges. Returns what has moved. */
  #arrange(holder: Id): Iterable<Id> {
    const object = this.#current(holder);
    return this.#attempt(() => {
      if (object?.kind === 'kanban') return this.#arrangeCards(object);
      if (object?.kind === 'stack') return this.#arrangeNotes(object);
      return object?.kind === 'mindmap_node' ? this.#arrangeTopics(object) : [];
    }, []);
  }

  #arrangeCards(kanban: ObjectOf<'kanban'>): Id[] {
    const cards = this.cardsIn(kanban.id);
    const known = this.#objects.get(kanban.id)?.texts ?? new Map<string, KnownText>();
    const { rects, height } = later().placesOfCards(
      kanban,
      cards,
      this.#sizesOf(kanban, known),
      (card, width) => {
        const texts = new Map(this.#objects.get(card.id)?.texts);
        return this.#sizeOf({ ...card, props: { ...card.props, width } }, texts).height;
      },
    );
    this.#heights.set(kanban.id, height);
    for (const [id, { x, y, width }] of rects) {
      this.#places.set(id, { x, y, props: { width }, way: NO_WAY });
    }
    const arranged = [kanban.id, ...rects.keys()];
    for (const id of arranged) this.#put(id);
    return arranged;
  }

  #arrangeNotes(stack: ObjectOf<'stack'>): Id[] {
    const notes = this.notesIn(stack.id);
    const { x, y, format, scale, fan } = stack.props;
    const places = later().placesInStack(stack, notes.length);
    for (const [index, { id }] of notes.entries()) {
      if (fan === 'closed' && index > 0) this.#folded.add(id);
      else this.#folded.delete(id);
      const props = { format, scale, rotation: 0 };
      this.#places.set(id, { x: x + (places[index] ?? 0), y, props, way: NO_WAY });
    }
    this.#papers.set(
      stack.id,
      notes.map(({ props: { color } }) => color),
    );
    // The number of notes is its text.
    this.#captions.delete(stack);
    const arranged = [stack.id, ...notes.map(({ id }) => id)];
    for (const id of arranged) this.#put(id);
    return arranged;
  }

  #arrangeTopics(root: ObjectOf<'mindmap_node'>): Id[] {
    const below = this.topicsBelow(root.id);
    const topicOf = (topic: ObjectOf<'mindmap_node'>): Topic => {
      const { id, props } = topic;
      const texts = new Map(this.#objects.get(id)?.texts);
      return { id, ...props, ...this.#sizeOf(topic, texts) };
    };
    const topics = [...below].flatMap((id) => {
      const topic = this.#current(id);
      return topic?.kind === 'mindmap_node' ? topicOf(topic) : [];
    });
    const { arrangeTree, wayToBranch } = later();
    const { rects, hidden } = arrangeTree(topicOf(root), root.props, topics);
    for (const id of [root.id, ...below]) this.#hiddenTopics.delete(id);
    for (const [id, count] of hidden) this.#hiddenTopics.set(id, count);
    for (const { id, branch } of topics) {
      const [rect, from] = [rects.get(id), rects.get(branch ?? '')];
      if (rect === undefined || from === undefined) {
        this.#folded.add(id);
        this.#places.delete(id);
        continue;
      }
      this.#folded.delete(id);
      const { x, y } = rect;
      this.#places.set(id, { x, y, props: {}, way: wayToBranch(rect, from) });
    }
    // The number of hidden topics is one of its texts.
    this.#captions.delete(root);
    const arranged = [root.id, ...below];
    for (const id of arranged) this.#put(id);
    return arranged;
  }

  /** The object as it is shown, where others decide about its place. */
  #placed(id: Id): BoardObject | undefined {
    const object = this.#current(id);
    const place = this.#places.get(id);
    if (object === undefined || place === undefined) return object;
    const { x, y } = place;
    return { ...object, props: { ...object.props, x, y, ...place.props } } as BoardObject;
  }

  #put(id: Id): void {
    const object = this.#folded.has(id) ? undefined : this.#placed(id);
    const known = this.#objects.get(id);
    if (object?.kind === 'connector') {
      this.#connectors.add(id);
    } else if (this.#connectors.delete(id)) {
      this.#routes.forget(id);
    }
    // One that cannot be placed is missing from the picture, and nothing else is.
    const entry =
      object && this.#attempt<SceneObject | null>(() => this.#derive(object, known), null);
    if (object === undefined || !entry) {
      if (this.#objects.delete(id)) this.#layers = null;
      this.#obstacles = null;
      return;
    }
    this.#objects.set(id, entry);
    if (!isSameRect(obstacleRect(known), obstacleRect(entry))) this.#obstacles = null;
    const isInPlace =
      known?.object.props.order === object.props.order &&
      known.object.props.parent === object.props.parent;
    if (this.#layers !== null && isInPlace) this.#layers[known.layer] = entry;
    else this.#layers = null;
  }

  #obstacleRects(ids: Iterable<Id>): Rect[] {
    return [...ids].flatMap((id) => {
      return this.#apart.has(id) ? [] : (obstacleRect(this.#objects.get(id)) ?? []);
    });
  }

  /** Only connectors with right angles run around other objects. */
  #connectorsNear(rects: readonly Rect[], known: ReadonlySet<Id>): Id[] {
    return [...this.#connectors].filter((id) => {
      if (known.has(id)) return false;
      const entry = this.#objects.get(id);
      if (entry?.object.kind !== 'connector' || entry.object.props.route !== 'elbow') return false;
      const area = grow(entry.rect, OBSTACLE_REACH);
      return rects.some((rect) => intersects(area, rect));
    });
  }

  #wayOf(connector: Connector): Way {
    const input = this.#routeInput(connector);
    return this.#routes.pathOf(connector.id, input);
  }

  /** Both ends at the middle of their sides, or where a person has put them. */
  #endsOf(connector: Connector, shiftOf: (id: Id) => Point): Record<EndName, Contact> {
    return connectorEnds(
      shifted(connector, shiftOf(connector.id)),
      (id) => {
        const object = this.#objects.get(id)?.object ?? this.#placed(id);
        return object === undefined ? undefined : shifted(object, shiftOf(id));
      },
      (id) => this.#objects.get(id)?.box.height,
    );
  }

  #routeInput(connector: Connector, shift?: (id: Id) => Point): RouteInput {
    const shiftOf = shift ?? ((): Point => NOWHERE);
    const { route, bend } = connector.props;
    const ends = this.#endsOf(connector, shiftOf);
    const rectAt = (end: EndName): Rect | null => {
      const target = connector.props[end].object;
      const entry = target === null ? undefined : this.#objects.get(target);
      return target === null || entry === undefined ? null : moved(entry.rect, shiftOf(target));
    };
    const { start, end } = ends;
    const area = grow(rectBetween(start, end), OBSTACLE_REACH);
    const targets = new Set(targetsOf(connector));
    const obstacles = route === 'elbow' ? this.#obstaclesIn(area, targets, shift) : [];
    return {
      ...{ start, startSide: start.side, startRect: rectAt('start') },
      ...{ end, endSide: end.side, endRect: rectAt('end') },
      ...{ obstacles, route, bend },
    };
  }

  /** What moves right now may come from anywhere, so then all of them are looked at. */
  #obstaclesIn(
    area: Rect,
    targets: ReadonlySet<Id>,
    shiftOf: ((id: Id) => Point) | undefined,
  ): Rect[] {
    this.#obstacles ??= new Obstacles(
      [...this.#objects.values()].flatMap(({ object, rect }) =>
        isObstacle(object) && !this.#apart.has(object.id) ? { id: object.id, rect } : [],
      ),
    );
    if (shiftOf === undefined) {
      return this.#obstacles.within(area).flatMap(({ id, rect }) => (targets.has(id) ? [] : rect));
    }
    return this.#obstacles.all.flatMap(({ id, rect }) => {
      if (targets.has(id)) return [];
      const { x, y } = shiftOf(id);
      const shown = x === 0 && y === 0 ? rect : moved(rect, { x, y });
      return intersects(shown, area) ? shown : [];
    });
  }

  #derive(object: BoardObject, known: SceneObject | undefined): SceneObject {
    const isSame = known !== undefined && this.#looksLike(known.object, object);
    const elsewhere = isSame ? this.#movedTo(object, known) : null;
    if (elsewhere !== null) return elsewhere;
    const texts = new Map(known?.texts);
    const rest = { object, texts, group: null, isLaidOut: false, layer: known?.layer ?? 0 };
    if (object.kind === 'connector') {
      const way = this.#wayOf(object);
      const rect = boundsOf(way) ?? { x: 0, y: 0, width: 0, height: 0 };
      const box = { ...rect, rotation: 0, turnsAround: 'center' } as const;
      const placed = { rect, box, matrix: ON_THE_BOARD, way };
      return { ...rest, ...placed, extent: this.#extentOf(object, { ...placed, texts }) };
    }
    const { width, height } = this.#sizeOf(object, texts);
    const { x, y } = object.props;
    const box: TurnedRect = {
      x,
      y,
      width,
      height,
      rotation: 'rotation' in object.props ? object.props.rotation : 0,
      turnsAround: kinds[object.kind].abilities.turnsAround ?? 'center',
    };
    const around = viewOf(object).overhang?.(object) ?? 0;
    const visible: TurnedRect = { ...box, ...grow(box, around) };
    const placed = {
      rect: box.rotation === 0 ? grow({ x, y, width, height }, around) : outerRectOf(visible),
      box: visible,
      matrix: matrixOf(box),
      way: this.#places.get(object.id)?.way ?? NO_WAY,
    };
    return { ...rest, ...placed, extent: this.#extentOf(object, { ...placed, texts }) };
  }

  /**
   * An object that only lies somewhere else keeps its size, its texts and its drawing. Null for a
   * connector that runs differently now.
   */
  #movedTo(object: BoardObject, before: SceneObject): SceneObject | null {
    const place =
      object.kind === 'connector' ? this.#wayMoved(object, before) : placeOf(object, before);
    if (place === null) return null;
    const { by, matrix, ...placed } = place;
    const texts = new Map(before.texts);
    for (const [field, text] of texts) {
      if (text.object === before.object) texts.set(field, { ...text, object });
    }
    const captions = this.#captions.get(before.object);
    if (captions !== undefined) this.#captions.set(object, captions);
    const extent = moved(before.extent, by);
    const group = before.group && movedGroup(before.group, { matrix, bounds: extent });
    // The drawing of a connector is in coordinates of the board, so there only the drawing moves.
    const own = object.kind === 'connector' ? ON_THE_BOARD : matrix;
    return { ...before, ...placed, object, texts, extent, group, matrix: own };
  }

  #wayMoved(connector: Connector, before: SceneObject): PlaceElsewhere | null {
    const way = this.#wayOf(connector);
    const by = shiftBetween(before.way, way);
    if (by === null) return null;
    const [a, b, c, d, e, f] = before.group?.matrix ?? ON_THE_BOARD;
    const [rect, box] = [moved(before.rect, by), { ...before.box, ...moved(before.box, by) }];
    return { by, way, rect, box, matrix: [a, b, c, d, e + by.x, f + by.y] };
  }

  /** Whether two versions of an object differ in nothing but their place on the board. */
  #looksLike(before: BoardObject, after: BoardObject): boolean {
    if (before.kind !== after.kind || before.texts !== after.texts) return false;
    if (this.#writing?.object === after.id) return false;
    // Without a change to it, something else has, for example the names of people.
    if (before === after) return after.kind === 'connector';
    // These show more than what they consist of themselves.
    const { kind } = after;
    if (kind === 'stack' || kind === 'kanban' || kind === 'mindmap_node') return false;
    if (this.#places.has(after.id)) return false;
    const [old, now] = [propsOf(before), propsOf(after)];
    const names = Object.keys(now);
    return (
      names.length === Object.keys(old).length &&
      names.every((name) => placeProps.has(name) || now[name] === old[name])
    );
  }

  /** An object that cannot be measured keeps its saved size. Drawing it fails too and reports why. */
  #measured(object: BoardObject, texts: Map<string, KnownText>): Size | undefined {
    try {
      return viewOf(object).measure?.(object, this.#sizesOf(object, texts));
    } catch {
      return undefined;
    }
  }

  #sizeOf(object: BoardObject, texts: Map<string, KnownText>): { width: number; height: number } {
    if (object.kind === 'stack' && areLaterPartsHere()) {
      return later().stackSize(object, this.#papers.get(object.id)?.length ?? 0);
    }
    const measured = this.#measured(object, texts);
    if (measured !== undefined) {
      const { width, height } = measured;
      return { width, height: Math.max(height, this.#heights.get(object.id) ?? 0) };
    }
    const { width, height } = objectSize(object);
    if (height !== 'content') return { width, height };
    if (this.#tools === null) return { width, height: 1 };
    const writing = this.#writing;
    if (writing?.object === object.id) {
      const placed = this.placeText(object, writing.field, writing.content);
      if (placed !== null) {
        const { layout } = placed.laidOut;
        return {
          width: placed.place.growsTo === null ? width : Math.max(1, Math.ceil(layout.width)),
          height: layout.lines.length * layout.lineHeight,
        };
      }
    }
    const { layout } = this.#textOf(object, 'text', texts, NO_WAY) ?? { layout: null };
    return { width, height: layout === null ? 1 : layout.lines.length * layout.lineHeight };
  }

  #captionsOf(object: BoardObject): Readonly<Record<string, string>> {
    const known = this.#captions.get(object);
    if (known !== undefined) return known;
    const count = this.#papers.get(object.id)?.length ?? this.#hiddenTopics.get(object.id) ?? 0;
    const captions = viewOf(object).captions?.(object, { ...this.#captionTools, count }) ?? {};
    this.#captions.set(object, captions);
    return captions;
  }

  /** How much room each text of an object takes, also the one that is being written. */
  #sizesOf(object: BoardObject, texts: Map<string, KnownText>): SizeOf {
    return (field) => {
      const writing = this.#writing;
      if (this.#tools !== null && writing?.object === object.id && writing.field === field) {
        const view = viewOf(object);
        const place = view.textBox(object, field, NO_WAY, NOTHING_LAID_OUT, this.#titleScale);
        const box = { ...place, width: place.growsTo ?? place.width };
        const { layout } = layOutText(styledParagraphs(writing.content), box, this.#tools);
        // Even without a character yet, somebody needs the room.
        return { width: Math.max(1, layout.width), height: heightOf(layout) };
      }
      const layout = this.#textOf(object, field, texts, NO_WAY)?.layout;
      return layout === undefined ? NO_SIZE : { width: layout.width, height: heightOf(layout) };
    };
  }

  #textOf(
    object: BoardObject,
    field: string,
    texts: Map<string, KnownText>,
    way: Way,
  ): LaidOutText | null {
    const content = object.texts[field]?.content;
    const known = texts.get(field);
    const titleScale = this.#titleScale;
    const isSame = known?.object === object && known.titleScale === titleScale;
    if (isSame && content !== undefined) return known.laidOut;
    const caption = content === undefined ? this.#captionsOf(object)[field] : undefined;
    if ((content === undefined && caption === undefined) || this.#tools === null) return null;
    const paragraphs =
      content === undefined ? [plainParagraph(caption ?? '')] : styledParagraphs(content);
    // Only its place depends on the other texts, and that is not needed here.
    const view = viewOf(object);
    const place = view.textBox(object, field, way, NOTHING_LAID_OUT, titleScale);
    const key = keyOf(place, paragraphs);
    const laidOut = known?.key === key ? known.laidOut : layOutText(paragraphs, place, this.#tools);
    texts.set(field, { object, titleScale, key, laidOut });
    return laidOut;
  }

  #placementOf(
    object: BoardObject,
    { width, height }: Size,
    way: Way,
    texts: Map<string, KnownText>,
  ): Placement {
    const sizeOf = this.#sizesOf(object, texts);
    return { width, height, way, sizeOf, titleScale: this.#titleScale };
  }

  #extentOf(
    object: BoardObject,
    placed: Pick<SceneObject, 'rect' | 'box' | 'matrix' | 'way' | 'texts'>,
  ): Rect {
    const placement = this.#placementOf(object, placed.box, placed.way, placed.texts);
    return extentOf(object, placed, placement);
  }

  #draw(entry: SceneObject, expanded: boolean): DrawGroup {
    const { object, extent, box, matrix, way, texts } = entry;
    const view = viewOf(object);
    const text = (field: string): LaidOutText | null => {
      const writing = this.#writing;
      if (writing?.object !== object.id || writing.field !== field) {
        return texts.get(field)?.laidOut ?? null;
      }
      const placed = this.placeText(object, field, writing.content);
      return placed === null ? null : withoutLetters(placed.laidOut);
    };
    const group = { object: object.id, matrix, bounds: extent };
    try {
      const placement = this.#placementOf(object, box, way, texts);
      const papers = this.#papers.get(object.id) ?? [];
      const person = shownPersonOf(object);
      const figure = person === null ? null : (this.#captionTools.figureOf?.(person) ?? null);
      const items = view.draw(object, { ...placement, text, expanded, papers, figure });
      return { ...group, opacity: view.opacity(object), items };
    } catch (error) {
      this.#onError(error);
      return { ...group, opacity: 1, items: [placeholder(object, box)] };
    }
  }
}

/** The last one of the entries that lies around a point, no matter what is on it or in it. */
export function topmostAround(point: Point, entries: readonly SceneObject[]): SceneObject | null {
  const found = entries.findLast(({ object, box, matrix }) => {
    const corner = { x: box.x - object.props.x, y: box.y - object.props.y };
    const { width, height } = box;
    return contains({ ...corner, width, height }, untransformed(matrix, point));
  });
  return found ?? null;
}

/** Whose figure belongs to the drawing of an object. */
function shownPersonOf(object: BoardObject): Id | null {
  if (object.kind === 'person_figure') return object.props.person;
  return isAssignable(object) ? object.props.assignee : null;
}

/** Whether some of its words follow from properties. Most shapes would only cost time. */
function hasCaptions(object: BoardObject): boolean {
  if (object.kind === 'shape') return object.props.assignee !== null;
  return viewOf(object).captions !== undefined;
}

interface PlaceElsewhere extends Pick<SceneObject, 'rect' | 'box' | 'matrix' | 'way'> {
  readonly by: Point;
}

/** Worked out from the new place, not from the way there, so that no error can add up. */
function placeOf(object: BoardObject, before: SceneObject): PlaceElsewhere {
  const { x, y } = object.props;
  const around = viewOf(object).overhang?.(object) ?? 0;
  const box = { ...before.box, x: x - around, y: y - around };
  const by = { x: x - before.object.props.x, y: y - before.object.props.y };
  const isLevel = box.rotation === 0;
  return {
    by,
    box,
    way: before.way,
    rect: isLevel ? { ...before.rect, x: box.x, y: box.y } : outerRectOf(box),
    matrix: isLevel ? [1, 0, 0, 1, x, y] : matrixOf({ ...box, ...grow(box, -around) }),
  };
}

/** How far a way has moved as a whole, null if it runs differently. */
function shiftBetween(before: Way, after: Way): Point | null {
  const [from, to] = [before[0], after[0]];
  if (from?.[0] !== 'M' || to?.[0] !== 'M' || before.length !== after.length) return null;
  const by = { x: to[1] - from[1], y: to[2] - from[2] };
  const isSame = after.every(([kind, ...numbers], index) => {
    const [oldKind, ...old] = before[index] ?? [];
    return (
      kind === oldKind &&
      numbers.every((value, at) => {
        const moved = Number(old[at]) + (at % 2 === 0 ? by.x : by.y);
        return Math.abs(value - moved) < SAME_WAY;
      })
    );
  });
  return isSame ? by : null;
}

/** From the letters of a text to the coordinates of its object, without the scale. */
function matrixOfText({ x, y, scale, turn = 0 }: TextPlace): Matrix {
  return placedAt(ON_THE_BOARD, { x: x * scale, y: y * scale, turn });
}

function heightOf({ lines, lineHeight }: LaidOutText['layout']): number {
  return lines.length * lineHeight;
}

function extentOf(
  object: BoardObject,
  { rect, matrix }: Pick<SceneObject, 'rect' | 'matrix'>,
  placement: Placement,
): Rect {
  const own = viewOf(object).extent?.(object, placement);
  if (own === undefined) return rect;
  const corners = [
    { x: own.x, y: own.y },
    { x: own.x + own.width, y: own.y },
    { x: own.x, y: own.y + own.height },
    { x: own.x + own.width, y: own.y + own.height },
  ].map((corner) => transformed(matrix, corner));
  return union([rect, ...corners.map((corner) => ({ ...corner, width: 0, height: 0 }))]) ?? rect;
}

function membersByGroup(layers: readonly SceneObject[]): Map<Id, Id[]> {
  const members = new Map<Id, Id[]>();
  for (const { object } of layers) {
    for (const group of object.props.groups) {
      const known = members.get(group);
      if (known === undefined) members.set(group, [object.id]);
      else known.push(object.id);
    }
  }
  return members;
}

function matrixOf(box: TurnedRect): Matrix {
  if (box.rotation === 0) return [1, 0, 0, 1, box.x, box.y];
  const angle = (box.rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [{ x, y }] = cornersOf(box);
  return [cos, sin, -sin, cos, x, y];
}

function shifted<T extends BoardObject>(object: T, by: Point): T {
  if (by.x === 0 && by.y === 0) return object;
  return { ...object, props: { ...object.props, ...movedBy(object, by) } };
}

/** Both ends of a connector that are at an object. Nothing else has any. */
export function targetsOf(object: BoardObject | undefined): Id[] {
  if (object?.kind !== 'connector') return [];
  const { start, end } = object.props;
  return [start.object, end.object].filter((target) => target !== null);
}

/** Connectors run through frames and lanes, because what they connect lies within. */
function isObstacle(object: BoardObject): boolean {
  return !holdsAnything(object) && canConnect(object);
}

function obstacleRect(entry: SceneObject | undefined): Rect | null {
  return entry !== undefined && isObstacle(entry.object) ? entry.rect : null;
}

/** Stands for an object that cannot be drawn. */
function placeholder({ kind }: BoardObject, { x, y, width, height }: Rect): DrawItem {
  const corner = kind === 'connector' ? { x, y } : { x: 0, y: 0 };
  return {
    type: 'path',
    path: rectanglePath({ ...corner, width, height }),
    fill: null,
    stroke: { color: 'ink-soft', width: 2, style: 'dashed' },
  };
}

/** What the canvas shows of a text in a writing field, null if that is nothing. */
function withoutLetters(text: LaidOutText): LaidOutText | null {
  const isAnything = text.layout.lines.some(
    ({ marker, parts }) =>
      marker !== null ||
      parts.some(({ look }) => look.underline || look.strike || look.href !== null),
  );
  return isAnything ? { ...text, isWritten: true } : null;
}

function layOutText(
  paragraphs: readonly StyledParagraph[],
  place: TextPlace,
  { measure, splitWord, onItalic }: TextTools,
): LaidOutText {
  if (hasItalic(paragraphs)) onItalic?.();
  return {
    paragraphs: paragraphs.map(({ text }) => text),
    layout: layoutText(paragraphs, place, measure, splitWord),
    boxWidth: place.width,
  };
}

function keyOf(place: TextPlace, paragraphs: readonly StyledParagraph[]): string {
  const { width, height, align, verticalAlign, attempts } = place;
  const [first] = attempts;
  const box = [width, height, align, verticalAlign, attempts.length, first?.fontSize];
  return JSON.stringify([box, paragraphs]);
}
