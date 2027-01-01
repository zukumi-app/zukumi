import type { Point } from '@zukumi/model';
import type { Snap } from '../snapping/snap.ts';
import type { Snapping } from '../tools/tool.ts';
import type { SceneObject } from '../scene/scene-object.ts';

/** Snapping on the board, which also knows what sizes others have. */
export interface BoardSnapping extends Snapping {
  heightsAround: (note: SceneObject) => readonly number[];
}

const nowhere = (): Snap => ({ by: { x: 0, y: 0 }, guides: [] });

/** Everything stays where the person puts it, until the code that lines things up is there. */
export const withoutSnapping: BoardSnapping = {
  move: nowhere,
  place: nowhere,
  resize: nowhere,
  corner: (point: Point) => point,
  heightsAround: () => [],
};
