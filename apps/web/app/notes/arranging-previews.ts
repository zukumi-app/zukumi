import type { Id, ObjectOf, Rect } from '@zukumi/model';
import type { Arranging } from './arranging';
import { columnPlan, columnsSize, type Note, type TitledColumn } from './column-plan';
import { filledFrames, framePlan } from './frame-plan';
import { isNote, type Board } from './use-arranging';

export function previewColumns(
  arranging: Arranging,
  board: Board | null,
  columns: readonly TitledColumn[],
): void {
  const view = board?.session?.view;
  if (view === undefined || columns.length === 0) {
    arranging.preview(null);
    return;
  }
  const corner = arranging.freePlace(columnsSize(columns));
  arranging.preview(columnPlan(columns, corner, { view, newId: () => crypto.randomUUID() }));
}

export function previewDeal(
  arranging: Arranging,
  board: Board | null,
  dealt: ReadonlyMap<ObjectOf<'frame'>, readonly Id[]>,
): void {
  const view = board?.session?.view;
  if (board === null || view === undefined || dealt.size === 0) {
    arranging.preview(null);
    return;
  }
  const takenIn = (frame: Id, without: ReadonlySet<Id>): Rect[] =>
    [...view.ids()].flatMap((id) => {
      const isInside = view.get(id)?.props.parent === frame && !without.has(id);
      return isInside ? (board.engine.bounds(id) ?? []) : [];
    });
  const noteOf = (id: Id): Note | undefined => {
    const object = view.get(id);
    return object !== undefined && isNote(object) ? object : undefined;
  };
  arranging.preview(framePlan(filledFrames(dealt, noteOf, takenIn)));
}
