import {
  isVeiled,
  layerOrder,
  outerRect,
  withContent,
  type BoardObject,
  type DocumentView,
  type Id,
  type Rect,
  type WithheldContents,
} from '@zukumi/model';
import type { BoardView, PersonRef } from '@zukumi/model/service';
import { rectOnCanvas, type CanvasSize } from '../rounds/visible-rect';
import { overlaps } from '../selection/bar-place';

/** Says at a place on the canvas that something is hidden there. */
export interface Sign {
  /** The frame, or the hidden object itself. */
  readonly object: BoardObject;
  /** What is hidden, for whoever may see it. */
  readonly part: WithheldContents | null;
  /** CSS pixels within the canvas. */
  readonly rect: Rect;
}

/** Smaller ones could neither be read nor pressed. */
const smallest = 24;

/** The frame whose contents are hidden, or the hidden object. `undefined` if the frame is gone. */
export function holderOf(part: WithheldContents, shared: DocumentView): BoardObject | undefined {
  return part.type === 'frame'
    ? shared.get(part.id)
    : part.objects.find(({ id }) => id === part.id);
}

/** Somebody else who has hidden something, `null` for the own or while nobody may be named. */
export function namedHider(
  { hiddenBy }: WithheldContents,
  own: Id | null,
  mayName: boolean,
): PersonRef | null {
  return mayName && hiddenBy?.id !== own ? hiddenBy : null;
}

export function veiledFrames(shared: DocumentView): BoardObject[] {
  return allOf(shared).filter(isVeiled);
}

export function signsOf(
  shared: DocumentView,
  parts: readonly WithheldContents[],
  view: BoardView,
  canvas: CanvasSize,
): Sign[] {
  const own = new Set(parts.map(({ id }) => id));
  const known = new Map(parts.flatMap(({ objects }) => objects.map((each) => [each.id, each])));
  const get = (id: Id) => shared.get(id) ?? known.get(id);
  const wanted = [
    ...parts.map((part) => ({ part, object: holderOf(part, shared) })),
    ...veiledFrames(shared)
      .filter(({ id }) => !own.has(id))
      .map((object) => ({ part: null, object })),
  ];
  const seen = { x: 0, y: 0, ...canvas };
  return wanted.flatMap(({ part, object }) => {
    if (object === undefined) return [];
    const rect = rectOnCanvas(outerRect(object, get), view, canvas);
    const isShown = Math.min(rect.width, rect.height) >= smallest && overlaps(rect, seen);
    return isShown ? [{ object, part, rect }] : [];
  });
}

/** Objects that only lie on the frame. They stay when its contents are hidden. */
export function countLyingOn(frame: BoardObject, shared: DocumentView): number {
  const get = (id: Id) => shared.get(id);
  const area = outerRect(frame, get);
  const inside = withContent([frame.id], shared);
  const layers = layerOrder(allOf(shared));
  return layers
    .slice(layers.indexOf(frame) + 1)
    .filter(
      (object) =>
        !inside.has(object.id) &&
        object.kind !== 'connector' &&
        overlaps(area, outerRect(object, get)),
    ).length;
}

/** Only people with full access may hide or show it then. Hidden contents are no longer on the board. */
export function holdsProtected(
  object: BoardObject,
  shared: DocumentView,
  parts: readonly WithheldContents[],
): boolean {
  const open = [...withContent([object.id], shared)].flatMap((id) => shared.get(id) ?? []);
  const hidden = parts.find(({ id }) => id === object.id)?.objects ?? [];
  return [object, ...open, ...hidden].some(({ props }) => props.protected);
}

function allOf(shared: DocumentView): BoardObject[] {
  return [...shared.ids()].flatMap((id) => shared.get(id) ?? []);
}
