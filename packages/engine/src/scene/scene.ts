import {
  directionFor,
  isInTurnedRect,
  outerRectOf,
  type BoardObject,
  type Direction,
  type Id,
  type ObjectOf,
  type Point,
  type Rect,
  type RichText,
} from '@zukumi/model';
import { isSameLine, routeConnector } from '../connectors/route.ts';
import type { LineGrips } from '../connectors/route-points.ts';
import { courseOf } from '../connectors/way.ts';
import { boundsOf, contains, intersects, type Size, union, untransformed } from '../geometry.ts';
import type { DrawGroup, LaidOutText } from '../kinds/draw-item.ts';
import { captionsOn, type PlacedCaption } from '../kinds/connector.ts';
import { viewOf } from '../kinds/index.ts';
import type { HitPart, LineSurroundings, TextPlace } from '../kinds/kind-view.ts';
import type { ParagraphRange, WrittenPlace } from '../text/index.ts';
import {
  type SceneObject,
  type Connector,
  type KnownText,
  NO_CROSSINGS,
  NO_SIZE,
  NO_WAY,
  topmostAround,
} from './scene-object.ts';
import { SceneObjects } from './scene-objects.ts';
import type { CheckOfField, ShownAssignees } from './texts.ts';

/**
 * What the board shows, derived from the document. Objects are derived anew only if they change,
 * and texts are laid out only where someone looks.
 */
export class Scene extends SceneObjects {
  /** Every movement of a pointer asks several times what lies at the same point. */
  #lastFound: {
    readonly causes: readonly number[];
    readonly entry: SceneObject | null;
  } | null = null;

  /** Whether the person may change protected objects. */
  setMayProtect(mayProtect: boolean): void {
    if (this.protection.setMayProtect(mayProtect)) this.revision += 1;
  }

  /**
   * Whether the person may not change the object at all. The server refuses it as well, for a frame
   * with hidden contents to everybody.
   */
  isProtected(object: BoardObject): boolean {
    return this.protection.isProtected(object);
  }

  /** Whether the object stays as it is, because somebody has locked or protected it. */
  isFixed(object: BoardObject): boolean {
    return this.protection.isFixed(object);
  }

  /** Whether nobody may write in it. A locked table can still be filled. */
  isTextFixed(object: BoardObject): boolean {
    return this.protection.isTextFixed(object);
  }

  /**
   * The font size on the board that a note takes by itself, whatever it has agreed on with others.
   * Null without text, or before the font is there.
   */
  naturalFontSize(note: ObjectOf<'note'> & BoardObject): number | null {
    return this.texts.naturalFontSize(note);
  }

  /** The font size the text of an object really has at scale 1. Null before the font is there. */
  shownFontSize(object: BoardObject): number | null {
    const texts = this.get(object.id)?.texts ?? new Map<string, KnownText>();
    return this.texts.textOf(object, 'text', texts, NO_WAY)?.layout.fontSize ?? null;
  }

  /** The notes of a stack, the top one first. They are as they were saved. */
  notesIn(stack: Id): ObjectOf<'note'>[] {
    this.catchUp();
    return this.arrangement.notesIn(stack);
  }

  /** The cards of a kanban board in no particular order. */
  cardsIn(kanban: Id): ObjectOf<'card'>[] {
    this.catchUp();
    return this.arrangement.cardsIn(kanban);
  }

  /** All topics that belong to one, over any number of others. */
  topicsBelow(id: Id): ReadonlySet<Id> {
    this.catchUp();
    return this.arrangement.topicsBelow(id);
  }

  /** How much room the texts of an object take, and from which side its columns run. */
  surroundingsOf(entry: SceneObject): Required<LineSurroundings> {
    return this.texts.surroundingsOf(entry);
  }

  get direction(): Direction {
    return directionFor(this.texts.captionTools.language);
  }

  /** How wide a text would be if no line had to break, 0 without one. */
  wholeWidthOf(object: BoardObject, field: string): number {
    return this.texts.wholeWidthOf(object, field);
  }

  /** Where a connector is taken to lead it elsewhere, null for all other objects. */
  lineGripsOf(object: BoardObject): LineGrips | null {
    return this.ways.lineGripsOf(object);
  }

  /** Whether a connector runs so close to a place without a point there that it needs none. */
  isNeedless(connector: Connector, index: number, place: Point, reach: number): boolean {
    return this.ways.isNeedless(connector, index, place, reach);
  }

  /** All connectors that run differently when the objects move: those among them and at them. */
  connectorsWith(ids: ReadonlySet<Id>): SceneObject[] {
    this.catchUp();
    return this.ways.connectorsWith(ids);
  }

  /** All connectors with an end at one of the objects. */
  connectorsAt(ids: ReadonlySet<Id>): SceneObject[] {
    this.catchUp();
    return this.ways.connectorsAt(ids);
  }

  /**
   * Where characters of an object stand, in its own coordinates and turned in degrees around the
   * middle. Empty if they are not visible.
   */
  placesOf(
    entry: SceneObject,
    field: string,
    paragraphs: ParagraphRange,
  ): (Rect & { readonly rotation: number })[] {
    return this.texts.placesOf(entry, field, paragraphs);
  }

  /** The circles on the board of everybody in charge of an object, as far as they are to be named. */
  assigneesOn(entry: SceneObject): ShownAssignees[] {
    return this.texts.assigneesOn(entry);
  }

  /** Where a text stands and how it breaks, also for a field that is being written in. */
  placeText(
    object: BoardObject,
    field: string,
    content: RichText,
  ): { place: TextPlace; laidOut: LaidOutText } | null {
    return this.texts.placeText(object, field, content);
  }
  /**
   * Whether the object keeps its place, because it is fixed or holds something the person may not
   * change. Everything else about it can still be changed.
   */
  isAnchored(object: BoardObject): boolean {
    if (this.isFixed(object)) return true;
    const { view, protection } = this;
    if (view === null) return false;
    this.catchUp();
    return protection.isAnchored(object, view);
  }

  /** The item of a check list at a point, unless its letters are smaller than the given size. */
  checkAt(entry: SceneObject, point: Point, smallest: number): CheckOfField | null {
    return this.texts.checkAt(entry, point, smallest);
  }

  /** The object, or what stands for it while it is hidden: its closed stack or a collapsed topic. */
  shownFor(id: Id): SceneObject | undefined {
    const seen = new Set<Id>();
    for (let next: Id | undefined = id; next !== undefined && !seen.has(next);) {
      const entry = this.get(next);
      if (entry !== undefined) return entry;
      seen.add(next);
      next = this.arrangement.leaderOf(next);
    }
    return undefined;
  }

  within(area: Rect): SceneObject[] {
    return this.layers.filter(({ extent }) => intersects(extent, area));
  }

  /** The top note of a closed stack stands for the stack. */
  objectAt(point: Point, tolerance: number): SceneObject | null {
    this.catchUp();
    const causes = [this.revision, point.x, point.y, tolerance];
    const last = this.#lastFound;
    if (last?.causes.every((cause, index) => cause === causes[index]) === true) return last.entry;
    const found = this.layers.findLast((entry) => this.#hit(entry, point, tolerance) !== null);
    const entry = found === undefined ? null : (this.closedStackOf(found.object) ?? found);
    this.#lastFound = { causes, entry };
    return entry;
  }

  /** Everything a press at a point could mean, from bottom to top. */
  objectsAt(point: Point, tolerance: number): SceneObject[] {
    this.catchUp();
    return this.layers.filter((entry) => this.#hit(entry, point, tolerance) !== null);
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
    if (kind !== 'note' || props.parent === null || this.isApart(id)) return null;
    const holder = this.get(props.parent);
    return holder?.object.kind === 'stack' && holder.object.props.fan === 'closed' ? holder : null;
  }

  /** From bottom to top, without notes that a closed stack stands for. */
  get selectable(): readonly SceneObject[] {
    return this.layers.filter(({ object }) => this.closedStackOf(object) === null);
  }

  /** Whether something else stands in place of the characters of a text. */
  hidesCharacters(object: BoardObject): boolean {
    return this.texts.hidesCharacters(object);
  }

  /** The text field a person means by a point on the object, null if there is no special one. */
  fieldAt(entry: SceneObject, point: Point): string | null {
    return this.#hit(entry, point, 0)?.field ?? null;
  }

  /** The place among the characters of a text that a person means by a point. Null if they see these. */
  writtenAt(entry: SceneObject, point: Point): WrittenPlace | null {
    return this.texts.writtenAt(entry, point);
  }

  #hit(entry: SceneObject, point: Point, tolerance: number): HitPart | null {
    const { object, extent, box, matrix, way } = entry;
    if (!contains(extent, point, tolerance)) return null;
    const own = untransformed(matrix, point);
    const placement = this.texts.placementOf(object, box, way, entry.texts);
    return viewOf(object).hit(object, own, tolerance, placement);
  }

  contentBounds(): Rect | null {
    return union(this.layers.map(({ extent }) => extent));
  }

  /** The drawing of an object, without texts that are not laid out yet. */
  groupOf(entry: SceneObject): DrawGroup {
    const crossings = this.ways.crossings?.of(entry) ?? NO_CROSSINGS;
    if (crossings !== entry.crossings) {
      entry.crossings = crossings;
      entry.group = null;
    }
    entry.group ??= this.texts.draw(entry, false);
    return entry.group;
  }

  /** The same for a picture in which not all of the others are where the scene has them. */
  groupAmong(entry: SceneObject, isThere: (id: Id) => boolean): DrawGroup {
    const group = this.groupOf(entry);
    const crossings = entry.crossings.filter(({ line }) => isThere(line));
    if (crossings.length === entry.crossings.length) return group;
    return this.texts.draw({ ...entry, crossings }, false);
  }

  /** Whether an object shows only a part of its text. */
  hidesText(entry: SceneObject): boolean {
    if (viewOf(entry.object).measure !== undefined) return false;
    this.layOut(entry);
    return [...entry.texts.values()].some(({ laidOut }) => laidOut.layout.overflows);
  }

  /** The object grown to its whole text. */
  expandedGroupOf(entry: SceneObject): DrawGroup {
    return this.texts.draw(entry, true);
  }

  /** The drawing of an object that is not on the board, with all its texts. */
  drawingOf(object: BoardObject): DrawGroup {
    const entry = this.derive(object, undefined);
    this.texts.layOutAll(entry);
    return this.texts.draw(entry, false);
  }

  /** How large an object would be, also one that is not on the board. */
  sizeOf(object: BoardObject): Size {
    return this.texts.sizeOf(object, new Map());
  }

  /**
   * Connectors as they run while objects are on their way. They show the final way at once, because
   * a person lays things down where they look right.
   */
  shiftedGroupsOf(connectors: readonly SceneObject[], shiftOf: (id: Id) => Point): DrawGroup[] {
    const isAtRest = ({ object }: SceneObject): boolean =>
      object.kind !== 'connector' || this.ways.isAtRest(object, shiftOf);
    const moving = connectors.map((entry) => {
      const { object } = entry;
      if (object.kind !== 'connector' || isAtRest(entry)) return entry;
      const way = routeConnector(this.ways.routeInput(object, shiftOf));
      const extent = this.texts.extentOf(object, { ...entry, way });
      return { ...entry, way, rect: boundsOf(way) ?? entry.rect, extent };
    });
    const crossings = this.ways.crossings?.whileMoving(moving, isAtRest) ?? [];
    return moving.map((entry, index) =>
      entry.object.kind === 'connector'
        ? this.texts.draw({ ...entry, crossings: crossings[index] ?? NO_CROSSINGS }, false)
        : this.groupOf(entry),
    );
  }

  /** The middle of a connector, as large as a text that stands there. */
  middleOf(connector: SceneObject): Rect {
    const course = courseOf(connector.way);
    const middle = course.at(course.length / 2);
    const covering = this.captionsOf(connector).find(({ box }) => isInTurnedRect(box, middle));
    return covering === undefined ? { ...middle, ...NO_SIZE } : outerRectOf(covering.box);
  }

  /** All of a connector together with what is written on it. */
  outlineOf(connector: SceneObject): Rect {
    const texts = this.captionsOf(connector).map(({ box }) => outerRectOf(box));
    return union([connector.rect, ...texts]) ?? connector.rect;
  }

  /** What is written on a connector, and where. Nothing for all other kinds. */
  captionsOf(entry: SceneObject): PlacedCaption[] {
    const { object, way } = entry;
    return object.kind === 'connector'
      ? captionsOn(object, way, this.surroundingsOf(entry).sizeOf)
      : [];
  }

  /**
   * Connectors that lie on the same line all the way, also in the other direction. From top to
   * bottom, with the given one among them. Nothing for all other kinds.
   */
  onSameLine(id: Id): Id[] {
    const line = this.get(id);
    if (line?.object.kind !== 'connector') return [];
    return this.layers
      .filter(({ object, way }) => object.kind === 'connector' && isSameLine(way, line.way))
      .map(({ object }) => object.id)
      .reverse();
  }
}
