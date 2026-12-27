import type { Id, Rect } from '@zukumi/model';
import { intersects } from '../geometry.ts';
import type { Scene } from '../scene/scene.ts';

/** Tells which places can be seen: with a slide only those on it, otherwise all. */
export function uncovered(scene: Scene, slide: Id | null = null): (place: Rect) => boolean {
  const area = slide === null ? undefined : scene.get(slide)?.rect;
  return area === undefined ? () => true : (place) => intersects(place, area);
}
