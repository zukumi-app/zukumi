import type {
  AnyObjectOf,
  ObjectKind,
  ObjectOf,
  Point,
  PropsByKind,
  TurnedRect,
} from '@zukumi/model';
import { rounded, type Size } from '../geometry.ts';
import { type Scaling, sizeAtScaleOne } from './reshaping.ts';

type Fit<K extends ObjectKind> = (object: ObjectOf<K>, box: TurnedRect) => Partial<PropsByKind[K]>;

interface Reshapes<K extends ObjectKind> {
  /** What gives it this place, size and angle. */
  readonly fit: Fit<K>;
  /** What scales it together with others. */
  scale: (object: ObjectOf<K>, box: TurnedRect, scaling: Scaling) => Partial<PropsByKind[K]>;
}

function placed({ x, y }: Point): Point {
  return { x: rounded(x), y: rounded(y) };
}

function turned(box: TurnedRect): Point & { readonly rotation: number } {
  // Just below a full turn, rounding would leave the range of angles.
  return { ...placed(box), rotation: rounded(box.rotation) % 360 };
}

function sized({ width, height }: Size): Size {
  return { width: rounded(width), height: rounded(height) };
}

/** A person can change its size, so it grows around its middle. */
function resizable<K extends ObjectKind>(fit: Fit<K>): Reshapes<K> {
  return {
    fit,
    scale: (object, box, { factor, place }) => {
      const [width, height] = [box.width * factor, box.height * factor];
      const middle = place({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
      const corner = { x: middle.x - width / 2, y: middle.y - height / 2 };
      return fit(object, { ...box, ...corner, width, height });
    },
  };
}

/** The box of a line has room for its width around the place of its points. */
function cornerScaled({ props }: { readonly props: Point }, box: TurnedRect, by: Scaling): Point {
  const corner = by.place(box);
  return placed({ x: corner.x + props.x - box.x, y: corner.y + props.y - box.y });
}

/** Keeps its size. */
const steady = {
  fit: (_object: unknown, box: TurnedRect) => placed(box),
  scale: cornerScaled,
};

const text: Reshapes<'text'> = {
  fit: ({ props }, box) => ({
    ...turned(box),
    // Turning alone must not end that it grows with its content.
    ...(box.width !== props.width && { width: rounded(box.width), sizing: 'fixed' }),
  }),
  scale: ({ props: { sizing, fontSize } }, box, { factor, place }) => {
    const width = box.width * factor;
    // Rounded down, the last word of a text that grows with its content would break.
    const wide = sizing === 'auto' ? Math.ceil(width) : width;
    return { ...placed(place(box)), width: rounded(wide), fontSize: rounded(fontSize * factor) };
  },
};

const connector: Reshapes<'connector'> = {
  fit: () => ({}),
  // Ends at objects follow those.
  scale: ({ props: { start, end } }, _box, { place }) => ({
    ...(start.object === null && { start: { ...start, ...placed(place(start)) } }),
    ...(end.object === null && { end: { ...end, ...placed(place(end)) } }),
  }),
};

const reshapes: { readonly [K in ObjectKind]: Reshapes<K> } = {
  note: resizable((note, box) => ({
    ...turned(box),
    scale: rounded(box.height / sizeAtScaleOne(note).height),
  })),
  text,
  shape: resizable((_shape, box) => ({ ...turned(box), ...sized(box) })),
  image: resizable((_image, box) => ({ ...turned(box), ...sized(box) })),
  frame: resizable((_frame, box) => ({ ...placed(box), ...sized(box) })),
  card: resizable((_card, box) => ({ ...placed(box), width: rounded(box.width) })),
  sticker: resizable((_sticker, box) => ({ ...turned(box), size: rounded(box.width) })),
  connector,
  hidden_sheet: { fit: () => ({}), scale: cornerScaled },
  kanban: steady,
  lanes: steady,
  link_card: steady,
  mindmap_node: steady,
  pad: steady,
  person_figure: steady,
  stack: steady,
  stroke: steady,
  table: steady,
};

/** The properties that give an object this place, size and angle. */
export function propsFor<K extends ObjectKind>(
  object: ObjectOf<K>,
  box: TurnedRect,
): Partial<PropsByKind[K]> {
  return reshapes[object.kind].fit(object, box);
}

/** The properties of an object that is scaled together with others. */
export function propsScaled<K extends ObjectKind>(
  object: ObjectOf<K>,
  box: TurnedRect,
  scaling: Scaling,
): Partial<PropsByKind[K]> {
  return reshapes[object.kind].scale(object, box, scaling);
}

/** The object with this place, size and angle. */
export function fittedTo<K extends ObjectKind>(
  object: ObjectOf<K>,
  box: TurnedRect,
): AnyObjectOf<K> {
  return { ...object, props: { ...object.props, ...propsFor(object, box) } };
}

/** The object scaled together with others. */
export function scaledWith<K extends ObjectKind>(
  object: ObjectOf<K>,
  box: TurnedRect,
  scaling: Scaling,
): AnyObjectOf<K> {
  return { ...object, props: { ...object.props, ...propsScaled(object, box, scaling) } };
}
