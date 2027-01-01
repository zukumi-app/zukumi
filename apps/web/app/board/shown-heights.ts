import type { Engine } from '@zukumi/engine';
import type { DocumentView, MeasuredHeight } from '@zukumi/model';

/** Heights as the canvas shows them. Texts, tables and kanban boards are only measured there. */
export function shownHeights(engine: Pick<Engine, 'sizeOf'>, view: DocumentView): MeasuredHeight {
  return (id) => {
    const object = view.get(id);
    return object === undefined ? undefined : engine.sizeOf(object).height;
  };
}
