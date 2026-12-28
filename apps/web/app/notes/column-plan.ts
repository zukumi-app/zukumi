import { tokens } from '@zukumi/design';
import {
  changedObject,
  emptyTextField,
  kinds,
  newObject,
  objectSize,
  orderRun,
  type BoardObject,
  type CreateOperation,
  type DocumentView,
  type Id,
  type ObjectOf,
  type Point,
  type RichText,
} from '@zukumi/model';

export type Note = ObjectOf<'note'>;

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface TitledColumn {
  readonly title: string;
  readonly notes: readonly Note[];
}

/** Another place for an object, or another height for a frame. */
interface PlannedMove {
  readonly op: 'set';
  readonly object: Id;
  readonly props: Readonly<{ x?: number; y?: number; parent?: Id | null; height?: number }>;
}

/** Changes that first show as a preview. Titles become texts when they are saved. */
export interface ArrangementPlan {
  readonly frames: readonly { readonly operation: CreateOperation; readonly title: string }[];
  readonly moves: readonly PlannedMove[];
}

const { gap } = tokens.boardObjects.series;
/** Between the edge of a frame and its notes, and from frame to frame. */
export const frameMargin = 40;
/** The title stands above the frame. */
export const titleRoom = 40;
const mostInAColumn = 6;

interface Layout {
  readonly cell: Size;
  readonly rows: number;
  /** Notes stand side by side once a column would get too long. */
  readonly widths: readonly number[];
}

function layoutOf(columns: readonly TitledColumn[]): Layout {
  const cell = largestOf(columns.flatMap(({ notes }) => notes));
  const longest = Math.max(1, ...columns.map(({ notes }) => notes.length));
  const rows = Math.min(mostInAColumn, longest);
  return {
    cell,
    rows,
    widths: columns.map(({ notes }) => {
      const across = Math.max(1, Math.ceil(notes.length / rows));
      return across * (cell.width + gap) - gap + 2 * frameMargin;
    }),
  };
}

/** Room for all columns side by side, with their titles. */
export function columnsSize(columns: readonly TitledColumn[]): Size {
  const { cell, rows, widths } = layoutOf(columns);
  const width = widths.reduce((sum, each) => sum + each + frameMargin, -frameMargin);
  return { width, height: titleRoom + frameHeight(cell, rows) };
}

function frameHeight({ height }: Size, rows: number): number {
  return rows * (height + gap) - gap + 2 * frameMargin;
}

/** A frame with a title for every column, and the notes one below the other in it. */
export function columnPlan(
  columns: readonly TitledColumn[],
  corner: Point,
  { view, newId }: { readonly view: DocumentView; newId: () => Id },
): ArrangementPlan {
  const { cell, rows, widths } = layoutOf(columns);
  const { lowest, lastPosition } = edgesOf(view);
  const orders = orderRun(null, lowest, columns.length);
  const positions = orderRun(lastPosition, null, columns.length);
  const top = Math.round(corner.y) + titleRoom;
  let left = Math.round(corner.x);
  const plan = columns.map(({ title, notes }, index) => {
    const object = newId();
    const width = widths[index] ?? 0;
    const place = { x: left, y: top, width, height: frameHeight(cell, rows) };
    const layer = { order: orders[index] ?? '', position: positions[index] ?? '' };
    const props = { ...kinds.frame.defaults(), ...place, ...layer };
    left += width + frameMargin;
    return {
      frame: { operation: { op: 'create', object, kind: 'frame', props } as const, title },
      moves: notes.map((note, position) =>
        moveTo(note, object, {
          x: place.x + frameMargin + Math.floor(position / rows) * (cell.width + gap),
          y: place.y + frameMargin + (position % rows) * (cell.height + gap),
        }),
      ),
    };
  });
  return {
    frames: plan.map(({ frame }) => frame),
    moves: plan.flatMap(({ moves }) => moves),
  };
}

export function moveTo({ id }: Note, parent: Id, { x, y }: Point): PlannedMove {
  return { op: 'set', object: id, props: { x, y, parent } };
}

function moved(object: BoardObject, { height, ...place }: PlannedMove['props']): BoardObject {
  const placed = changedObject(object, place);
  if (placed.kind !== 'frame' || height === undefined) return placed;
  return changedObject(placed, { height });
}

/** Everything the plan changes, as it will look. */
export function previewOf({ frames, moves }: ArrangementPlan, view: DocumentView): BoardObject[] {
  return [
    ...frames.flatMap(({ operation, title }) => {
      const frame = newObject(operation, null, 0);
      if (frame === null) return [];
      const text = { ...emptyTextField(frame.id), content: titleText(title) };
      return [{ ...frame, texts: { text } }];
    }),
    ...moves.flatMap(({ object, props }) => {
      const before = view.get(object);
      return before === undefined ? [] : [moved(before, props)];
    }),
  ];
}

export function titleText(title: string): RichText {
  return {
    type: 'doc',
    content: [
      title === ''
        ? { type: 'paragraph' }
        : { type: 'paragraph', content: [{ type: 'text', text: title }] },
    ],
  };
}

export function largestOf(notes: readonly Note[]): Size {
  const sizes = notes.map((note) => objectSize(note));
  return {
    width: Math.max(1, ...sizes.map(({ width }) => width)),
    height: Math.max(1, ...sizes.map(({ height }) => (height === 'content' ? 1 : height))),
  };
}

/** Frames go below everything and to the end of their list. */
export function edgesOf(view: DocumentView): {
  lowest: string | null;
  lastPosition: string | null;
} {
  let lowest: string | null = null;
  let lastPosition: string | null = null;
  for (const id of view.ids()) {
    const object = view.get(id);
    if (object === undefined) continue;
    const { order } = object.props;
    if (lowest === null || order < lowest) lowest = order;
    if (object.kind !== 'frame') continue;
    const { position } = object.props;
    if (lastPosition === null || position > lastPosition) lastPosition = position;
  }
  return { lowest, lastPosition };
}
