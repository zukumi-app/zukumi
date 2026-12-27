import { tokens } from '@zukumi/design';
import type { Id, ObjectOf, Point, Rect } from '@zukumi/model';
import {
  frameMargin,
  largestOf,
  moveTo,
  type ArrangementPlan,
  type Note,
  type Size,
} from './column-plan';

const { gap } = tokens.boardObjects.series;

export interface FilledFrame {
  readonly frame: ObjectOf<'frame'>;
  /** What already lies in it, without the notes that are dealt. */
  readonly taken: readonly Rect[];
  readonly notes: readonly Note[];
}

/** Puts notes on free places in frames. A frame without enough room grows downwards. */
export function framePlan(frames: readonly FilledFrame[]): ArrangementPlan {
  const cell = largestOf(frames.flatMap(({ notes }) => notes));
  const moves = frames.flatMap(({ frame, taken, notes }) => {
    const { x, y, width, height } = frame.props;
    const places = freePlaces({ x, y, width, height }, cell, taken, notes.length);
    const bottom = Math.max(0, ...places.map((place) => place.y + cell.height + frameMargin));
    const grown: ArrangementPlan['moves'] =
      bottom > y + height
        ? [{ op: 'set', object: frame.id, props: { height: Math.ceil(bottom - y) } }]
        : [];
    return [
      ...grown,
      ...notes.map((note, index) => moveTo(note, frame.id, places[index] ?? { x, y })),
    ];
  });
  return { frames: [], moves };
}

function freePlaces(area: Rect, cell: Size, taken: readonly Rect[], count: number): Point[] {
  const room = area.width - 2 * frameMargin + gap;
  const perRow = Math.max(1, Math.floor(room / (cell.width + gap)));
  const places: Point[] = [];
  for (let index = 0; places.length < count; index += 1) {
    const place = {
      x: area.x + frameMargin + (index % perRow) * (cell.width + gap),
      y: area.y + frameMargin + Math.floor(index / perRow) * (cell.height + gap),
    };
    if (!taken.some((rect) => intersects({ ...place, ...cell }, rect))) places.push(place);
  }
  return places;
}

function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Notes by the frame they are dealt to. */
export function filledFrames(
  dealt: ReadonlyMap<ObjectOf<'frame'>, readonly Id[]>,
  noteOf: (id: Id) => Note | undefined,
  takenIn: (frame: Id, without: ReadonlySet<Id>) => readonly Rect[],
): FilledFrame[] {
  const all = new Set([...dealt.values()].flat());
  return [...dealt].map(([frame, ids]) => ({
    frame,
    taken: takenIn(frame.id, all),
    notes: ids.flatMap((id) => noteOf(id) ?? []),
  }));
}
