import type { BoardSummary, PlaceChoice } from '@zukumi/model/service';
import { shallowRef } from 'vue';
import { placeKey } from './place-choices';

/** What is needed of the event of the browser. */
interface DragStart {
  readonly dataTransfer: Pick<DataTransfer, 'effectAllowed'> | null;
}

/** The board somebody is dragging right now, and the place under the pointer. */
const dragged = shallowRef<BoardSummary | null>(null);
const target = shallowRef<string | null>(null);

export function startDrag(event: DragStart, board: BoardSummary): void {
  if (board.right !== 'full' || event.dataTransfer === null) return;
  event.dataTransfer.effectAllowed = 'move';
  dragged.value = board;
}

export function endDrag(): void {
  dragged.value = null;
  target.value = null;
}

/** Lets the place take the board. */
export function dragOver(event: Pick<Event, 'preventDefault'>, place: PlaceChoice): void {
  if (dragged.value === null) return;
  event.preventDefault();
  target.value = placeKey(place);
}

export function dragLeave(): void {
  target.value = null;
}

export function isTarget(place: PlaceChoice): boolean {
  return target.value === placeKey(place);
}

/** Ends the drag and returns what has been dropped. */
export function takeDropped(): BoardSummary | null {
  const board = dragged.value;
  endDrag();
  return board;
}
