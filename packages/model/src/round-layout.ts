import type { Id, Point, Rect } from './base.ts';
import type { DocumentView } from './client/index.ts';
import { movedBy, outerRect, type Lookup } from './geometry/object-geometry.ts';
import { freePlaceIn, placeGap, placesInRows, type Size } from './geometry/room.ts';
import { kindDefinition } from './kinds/index.ts';
import { roomBelow } from './lane-content.ts';
import { withContent } from './layers.ts';
import { withProps } from './object-changes.ts';
import { toCoordinate, toLength } from './kinds/definition.ts';
import { objectSize, type BoardObject } from './objects.ts';
import type { RoundArea } from './rules/round.ts';
import type { ServerOperation } from './server-change.ts';

type Props = Record<string, unknown>;

/** On the whole board, a free place is looked for this far around the wanted one. */
const reach = 4_000;
/** Notes side by side if they lie in rows without an area that says how many fit. */
const fewestInRow = 5;

type Bounded = Exclude<RoundArea, { rect: null }>;

/**
 * Finds places for the notes of a round and makes room where there is none. Everything it moves on the
 * way ends up in its operations.
 */
export class RoundLayout {
  readonly #objects: Map<Id, BoardObject>;
  readonly #changes = new Map<Id, Props>();
  readonly #added = new Set<Id>();
  readonly #get: Lookup;

  constructor(objects: ReadonlyMap<Id, BoardObject>) {
    this.#objects = new Map(objects);
    this.#get = (id) => this.#objects.get(id);
  }

  /** Changes of the objects that were there before. */
  get operations(): ServerOperation[] {
    return [...this.#changes].map(([object, props]) => ({ op: 'set', object, props }));
  }

  get(id: Id): BoardObject | undefined {
    return this.#objects.get(id);
  }

  /** From now on it takes room and moves along with others. */
  add(object: BoardObject): void {
    this.#objects.set(object.id, object);
    this.#added.add(object.id);
  }

  /** The area as it is now. A frame can have grown. */
  current(area: RoundArea): RoundArea {
    return area.frame === null ? area : (this.areaIn(area.frame) ?? area);
  }

  /** The room in a frame, `undefined` if it is gone. */
  areaIn(frame: Id): Bounded | undefined {
    const object = this.#get(frame);
    return object === undefined ? undefined : { frame, rect: outerRect(object, this.#get) };
  }

  /** Objects take no room any more, for example because they get a place in rows. */
  remove(id: Id): void {
    this.#objects.delete(id);
  }

  /** Where the note may lie. The own sheet does not stand in its way. */
  place(area: RoundArea, own: Id, wanted: Point, size: Size): { place: Point; area: RoundArea } {
    const current = this.current(area);
    if (!isBounded(current)) return { place: this.#near(wanted, own, size), area: current };
    const before = current;
    const free = freePlaceIn(before.rect, wanted, size, this.#taken(before, own));
    if (free !== null) return { place: onBoard(free), area: before };
    const bottom = before.rect.y + before.rect.height;
    const room = size.height + placeGap;
    const grown = this.#grow(before, room);
    const newRow = { ...before.rect, y: bottom, height: size.height };
    // The row is there even if the area could not grow as far.
    const withRow = { ...before.rect, height: before.rect.height + room };
    const taken = this.#taken({ frame: before.frame, rect: withRow }, own);
    const place = freePlaceIn(newRow, { x: wanted.x, y: bottom }, size, taken);
    return { place: onBoard(place ?? { x: before.rect.x + placeGap, y: bottom }), area: grown };
  }

  /** Nothing has to make room on the whole board. Without a free place close by it stays there. */
  #near(wanted: Point, own: Id, size: Size): Point {
    const around = {
      x: wanted.x - reach,
      y: wanted.y - reach,
      width: 2 * reach + size.width,
      height: 2 * reach + size.height,
    };
    const taken = this.#taken({ rect: around, frame: null }, own);
    return onBoard(freePlaceIn(around, wanted, size, taken) ?? wanted);
  }

  /** Places in rows for notes of different sizes. */
  arrange(area: RoundArea, notes: readonly Size[]): { places: Point[]; area: RoundArea } {
    const before = this.current(area);
    const cell = {
      width: Math.max(...notes.map(({ width }) => width)),
      height: Math.max(...notes.map(({ height }) => height)),
    };
    if (!isBounded(before)) {
      const places = this.#rowsFrom(before.from, notes.length, cell);
      return { places: places.map(onBoard), area: before };
    }
    const places = placesInRows(before.rect, cell, notes.length, this.#taken(before, null));
    const bottom = Math.max(...places.map(({ y }) => y)) + cell.height + placeGap;
    const missing = bottom - (before.rect.y + before.rect.height);
    return {
      places: places.map(onBoard),
      area: missing > 0 ? this.#grow(before, missing) : before,
    };
  }

  /** Around everything that lies there and below. How many lie in a row follows from the count. */
  #rowsFrom(from: Point | null, count: number, cell: Size): Point[] {
    const inRow = Math.max(fewestInRow, Math.ceil(Math.sqrt(count)));
    const width = inRow * (cell.width + placeGap) + placeGap;
    const height = Math.ceil(count / inRow) * (cell.height + placeGap) + placeGap;
    const { x, y } = from ?? { x: toCoordinate(-width / 2), y: toCoordinate(-height / 2) };
    const rect = { x, y, width, height: Number.MAX_SAFE_INTEGER };
    return placesInRows(rect, cell, count, this.#taken({ rect, frame: null }, null));
  }

  /** Everything a note must not cover, also what reaches into the area from outside. */
  #taken({ rect, frame }: Bounded, own: Id | null): Rect[] {
    const holders = new Set<Id>();
    for (let next = frame; next !== null && !holders.has(next);) {
      holders.add(next);
      next = this.#get(next)?.props.parent ?? null;
    }
    const bottom = rect.y + rect.height;
    return [...this.#objects.values()].flatMap((object) => {
      if (object.kind === 'connector' || object.id === own || holders.has(object.id)) return [];
      const other = outerRect(object, this.#get);
      const reachesIn =
        other.y < bottom &&
        other.y + other.height > rect.y &&
        other.x < rect.x + rect.width &&
        other.x + other.width > rect.x;
      return reachesIn && !(holdsAny(object) && covers(other, rect)) ? [other] : [];
    });
  }

  /**
   * Lengthens the area at the bottom. What lies below moves along, and holders grow with it, both as
   * far as the board allows.
   */
  #grow({ rect, frame }: Bounded, by: number): Bounded {
    let bottom = rect.y + rect.height;
    let inside = frame;
    let innerBottom = bottom;
    const seen = new Set<Id>();
    for (;;) {
      const holder = this.#find(inside);
      this.#moveDown(holder?.props.parent ?? null, bottom, inside, by);
      if (holder === undefined || seen.has(holder.id)) break;
      seen.add(holder.id);
      this.#lengthen(holder, innerBottom, by);
      const next = this.#find(holder.props.parent);
      if (next === undefined) break;
      const outer = outerRect(next, this.#get);
      innerBottom = bottom;
      bottom = outer.y + outer.height;
      inside = next.id;
    }
    return { frame, rect: { ...rect, height: toLength(rect.height + by) } };
  }

  #find(id: Id | null): BoardObject | undefined {
    return id === null ? undefined : this.#get(id);
  }

  #lengthen(holder: BoardObject, bottom: number, by: number): void {
    if (holder.kind === 'lanes') this.#set(holder, roomBelow(holder, bottom, by));
    else if ('height' in holder.props) {
      this.#set(holder, { height: toLength(holder.props.height + by) });
    }
  }

  /** Moves everything with the same holder that begins below the given height. */
  #moveDown(parent: Id | null, bottom: number, except: Id | null, by: number): void {
    const below = [...this.#objects.values()].filter(
      (object) =>
        object.props.parent === parent &&
        object.id !== except &&
        outerRect(object, this.#get).y >= bottom - 0.5,
    );
    const view: DocumentView = {
      size: this.#objects.size,
      get: this.#get,
      ids: () => this.#objects.keys(),
    };
    for (const id of withContent(
      below.map((object) => object.id),
      view,
    )) {
      const object = this.#get(id);
      if (object !== undefined) this.#set(object, movedBy(object, { x: 0, y: by }));
    }
  }

  #set(object: BoardObject, props: Props): void {
    if (Object.keys(props).length === 0) return;
    this.#objects.set(object.id, withProps(object, props));
    if (this.#added.has(object.id)) return;
    this.#changes.set(object.id, { ...this.#changes.get(object.id), ...props });
  }
}

function onBoard({ x, y }: Point): Point {
  return { x: toCoordinate(x), y: toCoordinate(y) };
}

function isBounded(area: RoundArea): area is Bounded {
  return area.rect !== null;
}

/** Notes and sheets always have a height of their own. */
export function fixedSizeOf(object: Pick<BoardObject, 'kind' | 'props'>): Size {
  const { width, height } = objectSize(object);
  return { width, height: Number(height) };
}

function holdsAny({ kind }: BoardObject): boolean {
  return kindDefinition(kind).abilities.holds === 'any';
}

function covers(outer: Rect, inner: Rect): boolean {
  return (
    outer.x <= inner.x &&
    outer.y <= inner.y &&
    outer.x + outer.width >= inner.x + inner.width &&
    outer.y + outer.height >= inner.y + inner.height
  );
}
