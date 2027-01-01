import {
  type AnyObjectOf,
  type BoardObject,
  columnsOf,
  kinds,
  leastTableCell,
  type ObjectKind,
  type ObjectOf,
  type Point,
  type PropsByKind,
  rowsOf,
  type TableProps,
  type TurnedRect,
} from '@zukumi/model';
import { lookOf, sizedCells, withLooks, type ChangedLooks } from '@zukumi/model/tables';
import { rounded, type Size } from '../geometry.ts';
import type { SizeOf } from './kind-view.ts';
import { formatNear, type Scaling, sizeAtScaleOne } from './reshaping.ts';
import { withHeights, withShownRows, withWidths } from './table-sizes.ts';

type Fit<K extends ObjectKind> = (
  object: ObjectOf<K>,
  box: TurnedRect,
  /** The size it is shown with until then, if that is known. */
  from?: Size,
) => Partial<PropsByKind[K]>;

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
      return fit(object, { ...box, ...corner, width, height }, box);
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

/** Letters only have whole sizes. The width follows them, so that lines break the same way. */
function lettersScaled(
  { props: { sizing, fontSize: before } }: ObjectOf<'text'>,
  width: number,
  factor: number,
): Partial<PropsByKind['text']> {
  const fontSize = Math.round(before * factor);
  const wide = rounded((width * fontSize) / before);
  // Rounded down, the last word of a text that grows with its content would break.
  return { width: sizing === 'auto' ? Math.ceil(wide) : wide, fontSize };
}

const text: Reshapes<'text'> = {
  fit: (object, box, from) => {
    // Its height follows from its letters, so another one means larger or smaller letters.
    if (from !== undefined && box.height !== from.height) {
      return { ...turned(box), ...lettersScaled(object, from.width, box.height / from.height) };
    }
    // Turning alone must not end that it grows with its content.
    const isWider = box.width !== (from?.width ?? object.props.width);
    return { ...turned(box), ...(isWider && { width: rounded(box.width), sizing: 'fixed' }) };
  },
  scale: (object, box, { factor, place }) => ({
    ...placed(place(box)),
    ...lettersScaled(object, box.width, factor),
  }),
};

/** Shares a length among parts as they were shared before. None gets smaller than the least. */
function shared(sizes: readonly number[], total: number, least: number): number[] {
  let left = Math.max(total, least * sizes.length);
  let rest = sizes.reduce((sum, size) => sum + size, 0);
  return sizes.map((size, index) => {
    const most = left - least * (sizes.length - index - 1);
    const next = Math.max(least, Math.min(most, Math.round((left * size) / rest)));
    left -= next;
    rest -= size;
    return next;
  });
}

/** Cells with a size of their own keep their proportion to the others. */
function looksScaled(props: TableProps, factor: number): ChangedLooks {
  return withLooks(
    props,
    sizedCells(props).map(({ place, fontSize }) => [
      place,
      { ...lookOf(props, place), fontSize: Math.round(fontSize * factor) },
    ]),
  );
}

const table: Reshapes<'table'> = {
  fit: ({ props }, box) => {
    const before = kinds.table.size(props);
    const widths = columnsOf(props).map(({ value }) => value.width);
    const heights = rowsOf(props).map(({ value }) => value.height);
    return {
      ...placed(box),
      ...(box.width !== before.width &&
        withWidths(props, shared(widths, box.width, leastTableCell.width))),
      ...(box.height !== before.height &&
        withHeights(props, shared(heights, box.height, leastTableCell.height))),
    };
  },
  scale: ({ props }, box, { factor, place }) => ({
    ...placed(place(box)),
    fontSize: Math.round(props.fontSize * factor),
    ...looksScaled(props, factor),
    ...withWidths(
      props,
      columnsOf(props).map(({ value }) => rounded(value.width * factor)),
    ),
    ...withHeights(
      props,
      rowsOf(props).map(({ value }) => rounded(value.height * factor)),
    ),
  }),
};

const connector: Reshapes<'connector'> = {
  fit: () => ({}),
  // Ends at objects follow those.
  scale: ({ props: { start, end } }, _box, { place }) => ({
    ...(start.object === null && { start: { ...start, ...placed(place(start)) } }),
    ...(end.object === null && { end: { ...end, ...placed(place(end)) } }),
  }),
};

/** Nothing if the width still belongs to the format there is. */
function anotherFormat(
  { format: before }: Pick<PropsByKind['pad'], 'format'>,
  width: number,
  scale: number,
): Partial<Pick<PropsByKind['pad'], 'format'>> {
  const format = formatNear(width, scale);
  return format === before ? {} : { format };
}

const reshapes: { readonly [K in ObjectKind]: Reshapes<K> } = {
  note: resizable((note, box) => {
    const scale = rounded(box.height / sizeAtScaleOne(note).height);
    return { ...turned(box), scale, ...anotherFormat(note.props, box.width, scale) };
  }),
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
  pad: {
    ...steady,
    fit: ({ props }, box) => ({ ...placed(box), ...anotherFormat(props, box.width, props.scale) }),
  },
  person_figure: steady,
  stack: steady,
  stroke: steady,
  table,
};

/** The properties that give an object this place, size and angle. */
export function propsFor<K extends ObjectKind>(
  object: ObjectOf<K>,
  box: TurnedRect,
  from?: Size,
): Partial<PropsByKind[K]> {
  return reshapes[object.kind].fit(object, box, from);
}

/** The properties of an object that is scaled together with others. */
export function propsScaled<K extends ObjectKind>(
  object: ObjectOf<K>,
  box: TurnedRect,
  scaling: Scaling,
): Partial<PropsByKind[K]> {
  return reshapes[object.kind].scale(object, box, scaling);
}

/** The object as large as it is shown, if its texts have made it larger than it was chosen. */
export function asShown(object: BoardObject, sizeOf: SizeOf): BoardObject {
  return object.kind === 'table' ? withShownRows(object, sizeOf) : object;
}

/** The object with this place, size and angle, worked out from how it is shown. */
export function fittedTo<K extends ObjectKind>(
  object: ObjectOf<K>,
  box: TurnedRect,
  { object: shown, box: from }: { readonly object: ObjectOf<K>; readonly box: Size },
): AnyObjectOf<K> {
  return { ...object, props: { ...object.props, ...propsFor(shown, box, from) } };
}

/** The object scaled together with others. */
export function scaledWith<K extends ObjectKind>(
  object: ObjectOf<K>,
  box: TurnedRect,
  scaling: Scaling,
): AnyObjectOf<K> {
  return { ...object, props: { ...object.props, ...propsScaled(object, box, scaling) } };
}
