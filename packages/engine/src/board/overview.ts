import type { Point, PresentPerson, Rect } from '@zukumi/model';
import { type MapSurface, Minimap } from '../minimap/minimap.ts';
import type { Palette } from '../render/palette.ts';
import type { Scene } from '../scene/scene.ts';
import type { Viewport } from './viewport.ts';

export { surfaceOf } from '../minimap/surface.ts';

/**
 * The map of the whole board. It is drawn at once, so that it answers the first press, and later
 * only when something on it has changed.
 */
export class Overview {
  readonly #map: Minimap;
  readonly #scene: Scene;
  readonly #viewport: Viewport;
  #drawn: readonly unknown[] = [];
  #content: { readonly revision: number; readonly bounds: Rect | null } | null = null;

  constructor(
    surface: MapSurface,
    { scene, viewport }: { readonly scene: Scene; readonly viewport: Viewport },
    { people, palette }: { people: readonly PresentPerson[]; palette: Palette },
    onLook: (center: Point, isDragged: boolean) => void,
  ) {
    this.#map = new Minimap(surface, onLook);
    this.#scene = scene;
    this.#viewport = viewport;
    this.draw(people, palette);
  }

  draw(people: readonly PresentPerson[], palette: Palette): void {
    const scene = this.#scene;
    // Otherwise the revision would rise while the map is drawn.
    scene.catchUp();
    const { revision } = scene;
    const { camera, pixelRatio } = this.#viewport;
    const { visible } = camera;
    const { x, y, width, height } = visible;
    const causes = [revision, x, y, width, height, pixelRatio, people, palette];
    if (causes.every((cause, index) => cause === this.#drawn[index])) return;
    this.#drawn = causes;
    if (this.#content?.revision !== revision) {
      this.#content = { revision, bounds: scene.contentBounds() };
    }
    this.#map.draw(
      {
        revision,
        groups: () => scene.layers.map((entry) => scene.groupOf(entry)),
        content: this.#content.bounds,
        visible,
        people: people.flatMap(({ color, presence: { pointer } }) =>
          pointer === null ? [] : [{ at: pointer, color: `person-${color}` as const }],
        ),
        palette,
      },
      pixelRatio,
    );
  }

  destroy(): void {
    this.#map.destroy();
  }
}
