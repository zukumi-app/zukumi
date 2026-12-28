import type { Id, Point, PresentPerson, Rect } from '@zukumi/model';
import type { Palette } from '../render/palette.ts';
import { plateStyle } from './plate.ts';
import type { Sign } from './sign.ts';

const PENCIL = {
  path: 'M1.5 10.5 L2.2 7.8 L8.4 1.6 L10.4 3.6 L4.2 9.8 Z M7.2 2.8 L9.2 4.8',
  width: 12,
  height: 12,
};
const DISTANCE = 6;

/** Names of other people at the objects they have selected or are writing in. */
export class ForeignTags {
  readonly #layer: Sign;
  readonly #tags = new Map<Id, { readonly sign: Sign; object: Id }>();

  constructor(layer: Sign) {
    this.#layer = layer;
  }

  update(people: readonly PresentPerson[], palette: Palette): void {
    const seen = new Set<Id>();
    for (const person of people) {
      const { connection, presence } = person;
      const object = presence.writing ?? presence.selection[0];
      if (object === undefined) continue;
      seen.add(connection);
      const known = this.#tags.get(connection);
      const sign = known?.sign ?? this.#layer.add('');
      this.#tags.set(connection, { sign, object });

      decorate(sign, person, palette);
    }
    for (const [connection, { sign }] of this.#tags) {
      if (seen.has(connection)) continue;
      sign.element.remove();
      this.#tags.delete(connection);
    }
  }

  /** Follows the objects. People at the same object stand in a row. */
  place(rectOf: (object: Id) => Rect | null, toScreen: (point: Point) => Point): void {
    const taken = new Map<Id, number>();
    for (const { sign, object } of this.#tags.values()) {
      const { element } = sign;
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

function decorate(sign: Sign, { name, color, presence }: PresentPerson, palette: Palette): void {
  const { element } = sign;
  const isWriting = presence.writing !== null;
  const look = `${name} ${color} ${palette.theme} ${String(isWriting)}`;
  if (element.dataset['look'] === look) return;
  element.dataset['look'] = look;
  element.style.cssText = `${plateStyle(color, palette)}position:absolute;top:0;left:0;`;
  element.textContent = name;
  if (!isWriting) return;
  const style = 'fill:none;stroke:currentColor;stroke-width:1.2;stroke-linejoin:round;';
  sign.addIcon(PENCIL, style);
}
