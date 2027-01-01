import { isAssignable } from '@zukumi/model';
import type { ToolContext } from '../tools/tool.ts';
import type { Acting } from './acting.ts';
import { uncovered } from './uncovered.ts';

/** Whether people can be put in charge right now. */
export function asksAssignee({ board }: Acting): boolean {
  return board.settings.asksAssignee !== false;
}

/** What a figure can be dropped on to put its person in charge. */
export function givingOn(acting: Acting): Pick<ToolContext, 'isGivable' | 'takerAt'> {
  const { board, open, scene, viewport } = acting;
  return {
    isGivable: (id) => asksAssignee(acting) && open.get(id)?.object.kind === 'person_figure',
    takerAt: (point) => {
      const place = viewport.camera.toBoard(point);
      // Nobody can aim at what a slide covers.
      if (!uncovered(scene, board.settings.slide)({ ...place, width: 0, height: 0 })) return null;
      const found = open.objectAround(place, isAssignable);
      return found === null || open.isFixed(found.object) ? null : found.object.id;
    },
  };
}
