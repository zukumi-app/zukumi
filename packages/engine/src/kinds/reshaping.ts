import {
  cornersOf,
  kinds,
  noteScale,
  noteScaleSteps,
  objectSize,
  stickerSizes,
  type BoardObject,
  type ConnectorEnd,
  type Handle,
  type ObjectOf,
  type Point,
  type ResizeLimits,
  type TurnedRect,
} from '@zukumi/model';

const CORNERS: readonly Handle[] = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
const EDGES: readonly Handle[] = ['top', 'right', 'bottom', 'left'];
const SMALLEST_SIDE = 4;
const LARGEST_SIDE = 100_000;
const SMALLEST_FONT = 8;
const LARGEST_FONT = 400;

/** Where a person can take an object to change its size. */
export function handlesOf({ kind }: BoardObject): readonly Handle[] {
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
    const least = { width: SMALLEST_SIDE, height: SMALLEST_SIDE };
    const most = { width: LARGEST_SIDE, height: LARGEST_SIDE };
    return { limits: { keepsRatio: false, least, most }, heights: [] };
  }
  const { width, height } = sizeAtScaleOne(object);
  const sizeAt = (scale: number) => ({ width: width * scale, height: height * scale });
  return {
    limits: {
      keepsRatio: true,
      least: sizeAt(noteScale.min),
      most: sizeAt(noteScale.max),
    },
    heights: Object.values(noteScaleSteps).map((scale) => height * scale),
  };
}

/** The properties that give an object this place, size and angle. */
export function propsFor(object: BoardObject, box: TurnedRect): Record<string, number | string> {
  const { x, y, width, height, rotation } = box;
  const place: Record<string, number> = canTurn(object) ? { x, y, rotation } : { x, y };
  switch (object.kind) {
    case 'note':
      return { ...place, scale: height / sizeAtScaleOne(object).height };
    case 'text':
      // Turning alone must not end that it grows with its content.
      return width === object.props.width ? place : { ...place, width, sizing: 'fixed' };
    case 'shape':
    case 'frame':
    case 'image':
      return { ...place, width, height };
    case 'card':
      return { ...place, width };
    case 'sticker':
      return { ...place, size: width };
    case 'connector':
    case 'hidden_sheet':
      return {};
    default:
      return place;
  }
}

/** The smallest and the largest size with the proportions the object has now. */
function sizesInRatio({
  kind,
  props,
}: ObjectOf<'image'> | ObjectOf<'sticker'>): Pick<ResizeLimits, 'least' | 'most'> {
  const { width, height } = kind === 'image' ? props : { width: props.size, height: props.size };
  const [smallest, largest] =
    kind === 'image' ? [SMALLEST_SIDE, LARGEST_SIDE] : [stickerSizes.min, stickerSizes.max];
  const times = (factor: number) => ({ width: width * factor, height: height * factor });
  return {
    least: times(smallest / Math.min(width, height)),
    most: times(largest / Math.max(width, height)),
  };
}

/** How a kind changes when everything around it gets larger or smaller by the same factor. */
export interface Scaling {
  readonly factor: number;
  place(point: Point): Point;
}

/** The properties of an object that is scaled together with others. */
export function propsScaled(
  object: BoardObject,
  box: TurnedRect,
  scaling: Scaling,
): Record<string, number | string | ConnectorEnd> {
  const { factor } = scaling;
  if (object.kind === 'connector') {
    const { start, end } = object.props;
    // Ends at objects follow those.
    return {
      ...(start.object === null && { start: { ...start, ...scaling.place(start) } }),
      ...(end.object === null && { end: { ...end, ...scaling.place(end) } }),
    };
  }
  const isFixed = handlesOf(object).length === 0;
  const { width, height } = isFixed
    ? box
    : { width: box.width * factor, height: box.height * factor };
  if (isFixed || box.turnsAround === 'origin') {
    const corner = scaling.place(box);
    if (object.kind !== 'text') {
      // The box of a line has room for its width around the place of its points.
      const { x, y } = object.props;
      return { x: corner.x + x - box.x, y: corner.y + y - box.y };
    }
    const { sizing, fontSize } = object.props;
    // Rounded down, the last word of a text that grows with its content would break.
    const wide = sizing === 'auto' ? Math.ceil(width) : width;
    return { ...corner, width: wide, fontSize: fontSize * factor };
  }
  const middle = scaling.place({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  const corner = { x: middle.x - width / 2, y: middle.y - height / 2 };
  return propsFor(object, { ...box, ...corner, width, height });
}

/** By which factors an object may be scaled. */
export function factorsOf(object: BoardObject, box: TurnedRect): { least: number; most: number } {
  if (handlesOf(object).length === 0) return { least: 0, most: Infinity };
  if (object.kind === 'text') {
    const { fontSize } = object.props;
    return { least: SMALLEST_FONT / fontSize, most: LARGEST_FONT / fontSize };
  }
  const { least, most } = reshapingOf(object).limits;
  return {
    least: Math.max(least.width / box.width, least.height / box.height),
    most: Math.min(most.width / box.width, most.height / box.height),
  };
}

function sizeAtScaleOne(note: Extract<BoardObject, { kind: 'note' }>) {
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
