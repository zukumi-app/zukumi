import type { Id, Point, PresentPerson, Rect } from '@zukumi/model';
import type { Palette } from '../render/palette.ts';
import { createElement, createIcon, plateStyle } from './elements.ts';

const PENCIL = {
  path: 'M1.5 10.5 L2.2 7.8 L8.4 1.6 L10.4 3.6 L4.2 9.8 Z M7.2 2.8 L9.2 4.8',
  width: 12,
  height: 12,
};
const DISTANCE = 6;

/** Names of other people at the objects they have selected or are writing in. */
export class ForeignTags {
  readonly #layer: HTMLElement;
  readonly #tags = new Map<Id, { readonly element: HTMLElement; object: Id }>();

  constructor(layer: HTMLElement) {
    this.#layer = layer;
  }

  update(people: readonly PresentPerson[], palette: Palette): void {
    const seen = new Set<Id>();
    for (const { connection, name, color, presence } of people) {
      const object = presence.writing ?? presence.selection[0];
      if (object === undefined) continue;
      seen.add(connection);
      const known = this.#tags.get(connection);
      const element = known?.element ?? createElement(this.#layer.ownerDocument, '');
      if (known === undefined) this.#layer.append(element);
      this.#tags.set(connection, { element, object });

      const isWriting = presence.writing !== null;
      const look = `${name} ${color} ${palette.theme} ${String(isWriting)}`;
      if (element.dataset.look === look) continue;
      element.dataset.look = look;
      element.style.cssText = `${plateStyle(color, palette)}position:absolute;top:0;left:0;`;
      element.textContent = name;
      if (isWriting) {
        const style = 'fill:none;stroke:currentColor;stroke-width:1.2;stroke-linejoin:round;';
        element.prepend(createIcon(element.ownerDocument, PENCIL, style));
      }
    }
    for (const [connection, { element }] of this.#tags) {
      if (seen.has(connection)) continue;
      element.remove();
      this.#tags.delete(connection);
    }
  }

  /** Follows the objects. People at the same object stand in a row. */
  place(rectOf: (object: Id) => Rect | null, toScreen: (point: Point) => Point): void {
    const taken = new Map<Id, number>();
    for (const { element, object } of this.#tags.values()) {
      const rect = rectOf(object);
      element.hidden = rect === null;
      element.style.display = rect === null ? 'none' : 'flex';
      if (rect === null) continue;
      const before = taken.get(object) ?? 0;
      const { x, y } = toScreen(rect);
      element.style.transform = `translate(${(x + before).toFixed(1)}px, ${(y - DISTANCE).toFixed(1)}px) translateY(-100%)`;
      taken.set(object, before + element.offsetWidth + DISTANCE);
    }
  }
}
