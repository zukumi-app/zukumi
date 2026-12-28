import type { BoardObject, Operation, Point, Rect } from '@zukumi/model';
import { untilLoaded } from '~/loading/retry';
import { moveWithContent } from '~/selection/move';
import type { Frame } from '~/frames/frame-order';
import type { BoardCore } from './core';

export interface BoardMovingPart {
  readonly moveBy: (offset: Point) => void;
  readonly moveIntoFrame: (frame: Frame, area: Rect) => Promise<void>;
}

/** Moves what is selected. */
export function useBoardMoving(core: BoardCore): BoardMovingPart {
  /** Shows where the objects are now, because a position may lie far away. */
  function moveBy(offset: Point): void {
    const places = core.places.boardPlaces();
    if (places === null) return;
    showMoved(
      moveWithContent(
        core.movable.placeable.value,
        offset,
        places.view,
        (id) => places.boundsOf(id)?.height,
      ),
    );
  }

  const loadFramePlaces = untilLoaded(
    () => import('~/selection/into-frame'),
    core.contents.askAgain,
  );

  async function moveIntoFrame(frame: Frame, area: Rect): Promise<void> {
    const chosen = core.movable.placeable.value.map(({ id }) => id);
    const { moveInto } = await loadFramePlaces();
    const places = core.places.boardPlaces(chosen.some(core.objects.isHidden));
    if (places === null || !core.phase.mayEdit.value) return;
    // Meanwhile somebody may have chosen, changed or deleted something.
    const objects = chosen.flatMap((id) => places.view.get(id) ?? []);
    const goal = places.view.get(frame.id);
    if (goal?.kind === 'frame') showMoved(moveInto(goal, objects, area, places), objects);
  }

  function showMoved(
    operations: Operation[],
    [first]: readonly BoardObject[] = core.movable.placeable.value,
  ): void {
    if (first === undefined) return;
    core.undoing.change(operations);
    core.desk?.engine.camera.ensureVisible(first.id);
  }

  return { moveBy, moveIntoFrame };
}
