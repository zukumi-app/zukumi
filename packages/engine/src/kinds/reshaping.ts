import {
  columnsOf,
  cornersOf,
  kinds,
  leastTableCell,
  noteScale,
  noteScaleSteps,
  objectSize,
  rowsOf,
  stickerSizes,
  type BoardObject,
  type Handle,
  type ObjectOf,
  type Point,
  type ResizeLimits,
  type TurnedRect,
} from '@zukumi/model';
import type { Size } from '../geometry.ts';

const CORNERS: readonly Handle[] = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];

const EDGES: readonly Handle[] = ['top', 'right', 'bottom', 'left'];

/** At the other two sides a table is taken by its rows and columns. */
const TABLE_HANDLES: readonly Handle[] = [...CORNERS, 'right', 'bottom'];

/** A corner scales the letters, a side only changes where lines break. */
const TEXT_HANDLES: readonly Handle[] = [...CORNERS, 'left', 'right'];

const SMALLEST_SIDE = 4;

const SMALLEST: Size = { width: SMALLEST_SIDE, height: SMALLEST_SIDE };

const LARGEST_SIDE = 100_000;

const SMALLEST_FONT = 8;

const LARGEST_FONT = 400;

/** Where a person can take an object to change its size. */
export function handlesOf({ kind }: BoardObject): readonly Handle[] {
  if (kind === 'table') return TABLE_HANDLES;
  if (kind === 'text') return TEXT_HANDLES;
  switch (kinds[kind].abilities.resizes) {
    case 'free':
      return [...CORNERS, ...EDGES];
    case 'proportional':
      return CORNERS;
    case 'width':
      return ['left', 'right'];
    case 'none':
      return [];
  }
}

export function canTurn({ kind }: BoardObject): boolean {
  return kinds[kind].abilities.turnsAround !== null;
}

export interface Reshaping {
  readonly limits: ResizeLimits;
  /** Heights the object takes on when it comes close to them. */
  readonly heights: readonly number[];
}

export function reshapingOf(object: BoardObject): Reshaping {
  if (object.kind === 'image' || object.kind === 'sticker') {
    return { limits: { keepsRatio: true, ...sizesInRatio(object) }, heights: [] };
  }
  if (object.kind !== 'note') {
    const least = object.kind === 'table' ? leastTableSize(object) : SMALLEST;
    const most = { width: LARGEST_SIDE, height: LARGEST_SIDE };
    return { limits: { keepsRatio: false, least, most }, heights: [] };
  }
  const { width, height } = sizeAtScaleOne(object);
  const sizeAt = (scale: number): Size => ({ width: width * scale, height: height * scale });
  return {
    limits: {
      keepsRatio: true,
      least: sizeAt(noteScale.min),
      most: sizeAt(noteScale.max),
    },
    heights: Object.values(noteScaleSteps).map((scale) => height * scale),
  };
}

/** What counts when a corner is dragged. The letters of a text keep to the sizes there are. */
export function cornerLimitsOf(object: BoardObject, box: TurnedRect): ResizeLimits {
  if (object.kind !== 'text') return reshapingOf(object).limits;
  const { least, most } = factorsOf(object, box);
  const sizeAt = (factor: number): Size => ({
    width: box.width * factor,
    height: box.height * factor,
  });
  return { keepsRatio: true, least: sizeAt(least), most: sizeAt(most) };
}

/** So that every row and every column can still be read and hit. */
function leastTableSize({ props }: ObjectOf<'table'>): Size {
  return {
    width: leastTableCell.width * columnsOf(props).length,
    height: leastTableCell.height * rowsOf(props).length,
  };
}

/** The smallest and the largest size with the proportions the object has now. */
function sizesInRatio({
  kind,
  props,
}: ObjectOf<'image'> | ObjectOf<'sticker'>): Pick<ResizeLimits, 'least' | 'most'> {
  const { width, height } = kind === 'image' ? props : { width: props.size, height: props.size };
  const [smallest, largest] =
    kind === 'image' ? [SMALLEST_SIDE, LARGEST_SIDE] : [stickerSizes.min, stickerSizes.max];
  const times = (factor: number): Size => ({ width: width * factor, height: height * factor });
  return {
    least: times(smallest / Math.min(width, height)),
    most: times(largest / Math.max(width, height)),
  };
}

/** How a kind changes when everything around it gets larger or smaller by the same factor. */
export interface Scaling {
  readonly factor: number;
  place: (point: Point) => Point;
}

/** By which factors an object may be scaled. */
export function factorsOf(object: BoardObject, box: TurnedRect): { least: number; most: number } {
  if (handlesOf(object).length === 0) return { least: 0, most: Infinity };
  if (object.kind === 'text') {
    const { fontSize } = object.props;
    return { least: SMALLEST_FONT / fontSize, most: LARGEST_FONT / fontSize };
  }
  if (object.kind === 'table') {
    const { fontSize } = object.props;
    const largest = LARGEST_SIDE / Math.max(box.width, box.height);
    return { least: SMALLEST_FONT / fontSize, most: Math.min(LARGEST_FONT / fontSize, largest) };
  }
  const { least, most } = reshapingOf(object).limits;
  return {
    least: Math.max(least.width / box.width, least.height / box.height),
    most: Math.min(most.width / box.width, most.height / box.height),
  };
}

export function sizeAtScaleOne(note: ObjectOf<'note'>): Size {
  const { width, height } = objectSize({ ...note, props: { ...note.props, scale: 1 } });
  return { width, height: height === 'content' ? 0 : height };
}

/** Corners, and the middles of the sides between them. */
export function placeOfHandle(box: TurnedRect, handle: Handle): Point {
  const [topLeft, topRight, bottomRight, bottomLeft] = cornersOf(box);
  switch (handle) {
    case 'top-left':
      return topLeft;
    case 'top-right':
      return topRight;
    case 'bottom-right':
      return bottomRight;
    case 'bottom-left':
      return bottomLeft;
    case 'top':
      return middleOf(topLeft, topRight);
    case 'right':
      return middleOf(topRight, bottomRight);
    case 'bottom':
      return middleOf(bottomRight, bottomLeft);
    case 'left':
      return middleOf(bottomLeft, topLeft);
  }
}

function middleOf(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
