import type { ObjectTemplate } from '@zukumi/engine';
import type { DragOut, DragOutListeners, ScrollAxis } from './drag-out';

/** Says what comes onto the board, `null` for a drag that only chooses. */
export type ToolDrag = () => ObjectTemplate | null;

/** Nothing comes along with these, so a drag only chooses them. */
export function choosingListeners(
  dragOut: DragOut<ToolDrag>,
  act: () => void,
  scrolls?: ScrollAxis,
): DragOutListeners {
  return dragOut.listenersFor(() => {
    act();
    return null;
  }, scrolls);
}

/** A click without a pointer comes from the keyboard. */
export function isByKey({ detail }: Pick<MouseEvent, 'detail'>): boolean {
  return detail === 0;
}
