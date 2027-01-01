import type { Id, Rect } from '@zukumi/model';
import { intersects } from '../geometry.ts';
import type { Scene } from '../scene/scene.ts';

/** Tells which places can be seen: with a slide only those on it, none once it is gone, otherwise all. */
export function uncovered(scene: Scene, slide: Id | null = null): (place: Rect) => boolean {
  if (slide === null) return () => true;
  const area = scene.get(slide)?.rect;
  return area === undefined ? () => false : (place) => intersects(place, area);
}
