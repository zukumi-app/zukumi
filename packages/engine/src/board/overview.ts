import type { Point, PresentPerson } from '@zukumi/model';
import { type MapCanvas, Minimap } from '../minimap/minimap.ts';
import type { Palette } from '../render/palette.ts';
import type { Scene } from '../scene/scene.ts';
import type { Viewport } from './viewport.ts';

/**
 * The map of the whole board. It is drawn at once, so that it answers the first press, and later
 * only when something on it has changed.
 */
export class Overview {
  readonly #map: Minimap;
  readonly #scene: Scene;
  readonly #viewport: Viewport;
  #drawn: readonly unknown[] = [];

  constructor(
    canvas: MapCanvas,
    { scene, viewport }: { readonly scene: Scene; readonly viewport: Viewport },
    { people, palette }: { people: readonly PresentPerson[]; palette: Palette },
    onLook: (center: Point) => void,
  ) {
    this.#map = new Minimap(canvas, onLook);
    this.#scene = scene;
    this.#viewport = viewport;
    this.draw(people, palette);
  }

  draw(people: readonly PresentPerson[], palette: Palette): void {
    const { camera, pixelRatio } = this.#viewport;
    const { visible } = camera;
    const { x, y, width, height } = visible;
    const causes = [this.#scene.revision, x, y, width, height, pixelRatio, people, palette];
    if (causes.every((cause, index) => cause === this.#drawn[index])) return;
    this.#drawn = causes;
    this.#map.draw(
      {
        groups: this.#scene.layers.map((entry) => this.#scene.groupOf(entry)),
        content: this.#scene.contentBounds(),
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
