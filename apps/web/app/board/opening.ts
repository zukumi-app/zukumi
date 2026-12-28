import type { Id, Rect } from '@zukumi/model';
import type { BoardDetails, VisitedView } from '@zukumi/model/service';
import type { CanvasSize } from '../rounds/visible-rect';

/** Where the board opens: at the last visit, else at the start view. `null` shows everything. */
export function openingOf({
  view,
  startView,
}: Pick<BoardDetails, 'view' | 'startView'>): VisitedView | null {
  return view ?? startView;
}

/** Up to this factor in width and height a canvas counts as the same one. */
const similar = 1.5;

/** Whether what was seen on one canvas looks the same on the other. */
export function isSimilarCanvas(one: CanvasSize, other: CanvasSize): boolean {
  return (['width', 'height'] as const).every((side) => {
    const factor = one[side] / other[side];
    return factor <= similar && factor >= 1 / similar;
  });
}

/** What lies within an area as a whole. A frame that reaches beyond it was only partly in view. */
export function lyingIn(area: Rect, ids: Iterable<Id>, boundsOf: (id: Id) => Rect | null): Id[] {
  return [...ids].filter((id) => {
    const rect = boundsOf(id);
    return (
      rect !== null &&
      rect.x >= area.x &&
      rect.y >= area.y &&
      rect.x + rect.width <= area.x + area.width &&
      rect.y + rect.height <= area.y + area.height
    );
  });
}

const start = '#object=';

/** The object stands in the part of the address that browsers do not send to servers. */
export function objectPath(board: Id, object: Id): string {
  return `/boards/${board}${start}${object}`;
}

export function objectLink(origin: string, board: Id, object: Id): string {
  return `${origin}${objectPath(board, object)}`;
}

/** The object an address points at. */
export function linkedObject(hash: string): Id | null {
  return hash.startsWith(start) ? hash.slice(start.length) : null;
}
