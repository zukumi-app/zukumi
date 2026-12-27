import { type Id, type Point, type Rect } from './base.ts';
import { type DocumentView } from './client/index.ts';
import { movedBy } from './geometry/object-geometry.ts';
import { lengths, toCoordinate } from './kinds/definition.ts';
import { lanesOf, type Lane } from './kinds/lanes.ts';
import { type BoardObject, type ObjectOf } from './objects.ts';
import { type Operation } from './operations.ts';

type Axis = 'x' | 'y';
type Holder = ObjectOf<'frame'> | ObjectOf<'lanes'>;
type ConnectorEndName = 'start' | 'end';

export interface RoomInput {
  readonly objects: DocumentView;
  /** Where an object lies. Topics and cards on a kanban board do not lie where they say. */
  readonly rectOf: (object: BoardObject) => Rect;
  readonly axis: Axis;
  /** Everything beyond this coordinate moves, to the right or down. */
  readonly line: number;
  /** Whether the server would refuse to change the object, for example because it is protected. */
  readonly isFixed: (object: BoardObject) => boolean;
}

/** What follows from the place of the line alone. It stays the same while someone drags. */
export interface RoomPlan {
  readonly axis: Axis;
  readonly line: number;
  /** With everything they hold. */
  readonly moved: ReadonlySet<Id>;
  /** Frames and lanes the line runs through. */
  readonly grown: ReadonlySet<Id>;
  /** They would move, but are locked or cannot be changed. */
  readonly held: ReadonlySet<Id>;
  /** Free ends of connectors that move on their own. */
  readonly ends: ReadonlyMap<Id, readonly ConnectorEndName[]>;
  /** Negative: how far a gap can be closed before something touches. */
  readonly least: number;
  readonly most: number;
}

export function planRoom(input: RoomInput): RoomPlan {
  return new Planner(input).plan();
}

/** Distances out of reach become the closest one that is possible. */
export function roomDistance({ least, most }: RoomPlan, wanted: number): number {
  return toCoordinate(Math.min(most, Math.max(least, wanted)));
}

/** Properties of the changed objects as they are afterwards. */
export function roomOperations(
  plan: RoomPlan,
  wanted: number,
  objects: Pick<DocumentView, 'get'>,
): Operation[] {
  const distance = roomDistance(plan, wanted);
  if (distance === 0) return [];
  const { axis, line, moved, grown, ends } = plan;
  const by: Point = axis === 'x' ? { x: distance, y: 0 } : { x: 0, y: distance };
  const changes = new Map<Id, Record<string, unknown>>();
  for (const id of moved) {
    const object = objects.get(id);
    if (object !== undefined) changes.set(id, movedBy(object, by));
  }
  for (const [id, names] of ends) {
    const object = objects.get(id);
    if (object === undefined) continue;
    const all = Object.entries(movedBy(object, by));
    changes.set(id, Object.fromEntries(all.filter(([name]) => names.some((end) => end === name))));
  }
  for (const id of grown) {
    const object = objects.get(id);
    if (object !== undefined && isHolder(object))
      changes.set(id, grownBy(object, axis, line, distance));
  }
  return [...changes]
    .filter(([, props]) => Object.keys(props).length > 0)
    .map(([object, props]) => ({ op: 'set', object, props }));
}

/** Something that moves or rests as a whole, along the axis and across it. */
interface Block {
  readonly start: number;
  readonly end: number;
  readonly near: number;
  readonly far: number;
}

/** A frame or lanes with the line in between. */
interface CutHolder extends Block {
  /** Where the part ends that grows. In lanes others can follow. */
  readonly partEnd: number;
}

class Planner {
  readonly #input: RoomInput;
  readonly #content: ReadonlyMap<Id | null, BoardObject[]>;
  readonly #moved = new Set<Id>();
  readonly #grown = new Set<Id>();
  readonly #held = new Set<Id>();
  readonly #ends = new Map<Id, ConnectorEndName[]>();
  readonly #moving: Block[] = [];
  readonly #resting: Block[] = [];
  /** Distances to edges that something moving or shrinking must not cross. */
  readonly #margins: number[] = [];
  #most = Infinity;

  constructor(input: RoomInput) {
    this.#input = input;
    const { objects } = input;
    const all = [...objects.ids()].flatMap((id) => objects.get(id) ?? []);
    this.#content = Map.groupBy(all, ({ props }) => {
      const holder = 'branch' in props && props.branch !== null ? props.branch : props.parent;
      return holder !== null && objects.get(holder) !== undefined ? holder : null;
    });
  }

  plan(): RoomPlan {
    this.#visit(this.#content.get(null) ?? [], null);
    const { axis, line } = this.#input;
    const isIdle = this.#moving.length === 0 && this.#grown.size === 0 && this.#ends.size === 0;
    const room = Math.min(closestContact(this.#moving, this.#resting), ...this.#margins);
    return {
      axis,
      line,
      moved: this.#moved,
      grown: this.#grown,
      held: this.#held,
      ends: this.#ends,
      least: isIdle ? 0 : -Math.max(0, room),
      most: isIdle ? 0 : Math.max(0, this.#most),
    };
  }

  /** Decides about everything one holder holds, or that lies on the board itself. */
  #visit(members: readonly BoardObject[], holder: CutHolder | null): void {
    const units = Map.groupBy(members, ({ id, props }) => props.groups[0] ?? id);
    for (const unit of units.values()) {
      const only = unit.length === 1 ? unit[0] : undefined;
      if (only?.kind === 'connector') this.#visitConnector(only);
      else if (only !== undefined && isHolder(only) && this.#isCut(this.#blockOf([only])))
        this.#visitCut(only, holder);
      else this.#visitWhole(unit, holder);
    }
  }

  #visitWhole(unit: readonly BoardObject[], holder: CutHolder | null): void {
    const all = this.#withContent(unit);
    // Connectors count only if there is nothing else, because they run where their objects are.
    const solid = all.filter(({ kind }) => kind !== 'connector');
    const block = this.#blockOf(solid.length > 0 ? solid : unit);
    const isBeyond = (block.start + block.end) / 2 > this.#input.line;
    if (!isBeyond) {
      this.#rest(block, holder);
      return;
    }
    if (unit.some(({ props }) => props.locked) || all.some((object) => this.#isFixed(object))) {
      for (const { id } of unit) this.#held.add(id);
      this.#rest(block, holder);
      return;
    }
    for (const { id } of all) this.#moved.add(id);
    this.#moving.push(block);
    if (holder !== null) this.#margins.push(block.start - holder.start);
  }

  /** The line runs through a frame or lanes. They grow, and only a part of what they hold moves. */
  #visitCut(object: Holder, holder: CutHolder | null): void {
    const block = this.#blockOf([object]);
    if (object.props.locked || this.#isFixed(object)) {
      this.#held.add(object.id);
      this.#rest(block, holder);
      return;
    }
    const { axis, line } = this.#input;
    const { size, end } = growingPart(object, axis, line);
    this.#grown.add(object.id);
    this.#margins.push(end - line, size - lengths.min);
    this.#most = Math.min(this.#most, lengths.max - size);
    this.#visit(this.#content.get(object.id) ?? [], { ...block, partEnd: end });
  }

  /** Ends at an object follow it anyway. */
  #visitConnector(connector: ObjectOf<'connector'>): void {
    const { id, props } = connector;
    const { axis, line } = this.#input;
    const names = (['start', 'end'] as const).filter(
      (name) => props[name].object === null && props[name][axis] > line,
    );
    if (names.length === 0) return;
    if (props.locked || this.#isFixed(connector)) this.#held.add(id);
    else this.#ends.set(id, names);
  }

  #rest(block: Block, holder: CutHolder | null): void {
    this.#resting.push(block);
    if (holder === null) return;
    // A holder never becomes smaller than what stays in it.
    const end = block.start < holder.partEnd ? holder.partEnd : holder.end;
    this.#margins.push(end - block.end);
  }

  /** Sheets stand for hidden notes of others. Only the server moves them. */
  #isFixed(object: BoardObject): boolean {
    return object.kind === 'hidden_sheet' || this.#input.isFixed(object);
  }

  #isCut({ start, end }: Block): boolean {
    return start < this.#input.line && this.#input.line < end;
  }

  #withContent(unit: readonly BoardObject[]): BoardObject[] {
    const all = new Set(unit);
    // A set also visits what is added on the way.
    for (const { id } of all) for (const held of this.#content.get(id) ?? []) all.add(held);
    return [...all];
  }

  #blockOf(objects: readonly BoardObject[]): Block {
    const { rectOf, axis } = this.#input;
    const rects = objects.map(rectOf);
    const [along, across] = axis === 'x' ? [spanX, spanY] : [spanY, spanX];
    return {
      start: Math.min(...rects.map((rect) => along(rect)[0])),
      end: Math.max(...rects.map((rect) => along(rect)[1])),
      near: Math.min(...rects.map((rect) => across(rect)[0])),
      far: Math.max(...rects.map((rect) => across(rect)[1])),
    };
  }
}

const spanX = ({ x, width }: Rect): [number, number] => [x, x + width];
const spanY = ({ y, height }: Rect): [number, number] => [y, y + height];

/** How far everything can move back until the first of it touches something that rests. */
function closestContact(moving: readonly Block[], resting: readonly Block[]): number {
  const byEnd = resting.toSorted((a, b) => b.end - a.end);
  let closest = Infinity;
  for (const block of moving) {
    for (const other of byEnd) {
      const gap = block.start - other.end;
      if (gap >= closest) break;
      if (gap >= 0 && other.near < block.far && block.near < other.far) closest = gap;
    }
  }
  return closest;
}

function isHolder(object: BoardObject): object is Holder {
  return object.kind === 'frame' || object.kind === 'lanes';
}

interface GrowingPart {
  /** The property that changes. */
  readonly name: string;
  /** `null` if the property is the size itself. */
  readonly lane: Lane | null;
  readonly size: number;
  /** Where the part ends on the board. */
  readonly end: number;
}

/** The size of a frame, the length of all lanes, or the width of the one lane at the line. */
function growingPart(object: Holder, axis: Axis, line: number): GrowingPart {
  const { props } = object;
  if (object.kind === 'frame') {
    const name = axis === 'x' ? 'width' : 'height';
    return { name, lane: null, size: object.props[name], end: props[axis] + object.props[name] };
  }
  const { direction, length } = object.props;
  if ((direction === 'rows') === (axis === 'x')) {
    return { name: 'length', lane: null, size: length, end: props[axis] + length };
  }
  let end = props[axis];
  for (const { id, value } of lanesOf(object.props)) {
    end += value.size;
    if (line < end) return { name: `lanes/${id}`, lane: value, size: value.size, end };
  }
  throw new Error('The line does not run through the lanes');
}

function grownBy(
  object: Holder,
  axis: Axis,
  line: number,
  distance: number,
): Record<string, unknown> {
  const { name, lane, size } = growingPart(object, axis, line);
  const grown = toCoordinate(size + distance);
  return { [name]: lane === null ? grown : { ...lane, size: grown } };
}
