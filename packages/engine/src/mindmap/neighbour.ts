import type { Id, Point } from '@zukumi/model';
import { centerOf } from '../geometry.ts';
import type { SceneView } from '../scene/open-scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';

/**
 * The topic an arrow leads to: the one it belongs to, the nearest one that belongs to it, or its
 * neighbour. Null at the end, and undefined for whatever has a place of its own, such as a root.
 */
export function topicBeside(id: Id, towards: Point, scene: SceneView): Id | null | undefined {
  const own = scene.get(id);
  if (own?.object.kind !== 'mindmap_node') return undefined;
  const branch = scene.get(own.object.props.branch ?? '');
  if (branch?.object.kind !== 'mindmap_node') return undefined;
  const middle = centerOf(own.rect);
  const root = centerOf(branch.rect);
  const growsRight = middle.x > root.x;
  if (towards.x !== 0) {
    if (towards.x > 0 !== growsRight) return branch.object.id;
    return nearest(middle.y, topicsOf(id, scene));
  }
  const further = topicsOf(branch.object.id, scene).filter(({ rect }) => {
    const { x, y } = centerOf(rect);
    return x > root.x === growsRight && (y - middle.y) * towards.y > 0;
  });
  return nearest(middle.y, further);
}

function topicsOf(branch: Id, scene: SceneView): SceneObject[] {
  return scene.layers.filter(
    ({ object }) => object.kind === 'mindmap_node' && object.props.branch === branch,
  );
}

function nearest(level: number, topics: readonly SceneObject[]): Id | null {
  const distanceOf = ({ rect }: SceneObject): number => Math.abs(centerOf(rect).y - level);
  return topics.toSorted((a, b) => distanceOf(a) - distanceOf(b))[0]?.object.id ?? null;
}
