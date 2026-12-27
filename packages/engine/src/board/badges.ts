import { tokens } from '@zukumi/design';
import type { Id, Point, Rect } from '@zukumi/model';
import type { Badge, Theme } from '../contract.ts';
import type { Size } from '../geometry.ts';
import { SMALLEST_READABLE } from '../render/text-atlas.ts';
import { badgeHeight as HEIGHT } from './badge-place.ts';
import { createElement } from './elements.ts';

const GAP = String(tokens.spacing[1]);
/** Plates may reach beyond a small object, so it may lie this far outside. */
const REACH = 240;
/** CSS pixels. Lower plates would only be specks. */
const LOWEST_PLATE = 6;

interface Row {
  readonly element: HTMLElement;
  look: string;
}

/** Short texts at the lower corners of objects, such as votes or reactions. */
export class Badges {
  readonly #layer: HTMLElement;
  readonly #rows = new Map<Id, Row>();

  constructor(layer: HTMLElement) {
    this.#layer = layer;
  }

  /** Several at the same corner stand in a row, in the given order. */
  update(badges: readonly Badge[], theme: Theme): void {
    const byObject = Map.groupBy(badges, ({ object }) => object);
    for (const [object, { element }] of this.#rows) {
      if (byObject.has(object)) continue;
      element.remove();
      this.#rows.delete(object);
    }
    for (const [object, own] of byObject) {
      const look = JSON.stringify([
        theme,
        own.map(({ corner, text, isStrong }) => [corner, text, isStrong]),
      ]);
      const row = this.#rows.get(object) ?? this.#create(object);
      if (row.look === look) continue;
      row.look = look;
      const corners = Map.groupBy(own, ({ corner }) => corner);
      row.element.replaceChildren(
        ...(['left', 'right'] as const).flatMap((corner) => {
          const shown = corners.get(corner);
          return shown === undefined ? [] : this.#plates(corner, shown, theme);
        }),
      );
    }
  }

  /** Follows the objects in place and size without turning. Unreadable texts leave empty plates. */
  place(
    rectOf: (object: Id) => Rect | null,
    toScreen: (point: Point) => Point,
    size: Size,
    zoom: number,
    insetOf: (object: Id) => number,
  ): void {
    const { fontSize } = tokens.typography.tiny;
    const isReadable = fontSize * zoom >= SMALLEST_READABLE;
    const [reach, height] = [REACH * zoom, HEIGHT * zoom];
    for (const [object, { element }] of this.#rows) {
      const rect = rectOf(object);
      const from = rect && toScreen(rect);
      const to = rect && toScreen({ x: rect.x + rect.width, y: rect.y + rect.height });
      const isVisible =
        rect !== null &&
        from !== null &&
        to !== null &&
        height >= LOWEST_PLATE &&
        to.x > -reach &&
        to.y > -height &&
        from.x < size.width + reach &&
        to.y < size.height + height;
      element.style.display = isVisible ? 'flex' : 'none';
      if (!isVisible) continue;
      const top = to.y - insetOf(object) * zoom;
      element.style.width = `${String(rect.width)}px`;
      element.style.fontSize = isReadable ? `${String(fontSize)}px` : '0';
      element.style.transform = `translate(${from.x.toFixed(1)}px, ${top.toFixed(1)}px) scale(${String(zoom)})`;
    }
  }

  /** As wide as the object. Without room for both corners the right one moves on to the right. */
  #create(object: Id): Row {
    const element = createElement(
      this.#layer.ownerDocument,
      `position:absolute;top:0;left:0;transform-origin:0 0;gap:${GAP}px;`,
    );
    this.#layer.append(element);
    const row = { element, look: '' };
    this.#rows.set(object, row);
    return row;
  }

  #plates(corner: Badge['corner'], badges: readonly Badge[], theme: Theme): HTMLElement {
    const { ownerDocument } = this.#layer;
    const plates = createElement(
      ownerDocument,
      `display:flex;flex:none;gap:${GAP}px;${corner === 'right' ? 'margin-left:auto;' : ''}`,
    );
    plates.append(
      ...badges.map(({ text, isStrong }) => {
        const plate = createElement(ownerDocument, plateStyle(theme, isStrong));
        plate.textContent = text;
        return plate;
      }),
    );
    return plates;
  }
}

function plateStyle(theme: Theme, isStrong: boolean): string {
  const scheme = tokens.colors[theme];
  const { tiny } = tokens.typography;
  return (
    'box-sizing:border-box;display:grid;place-items:center;white-space:nowrap;' +
    `min-width:${String(HEIGHT)}px;height:${String(HEIGHT)}px;padding:0 ${String(tokens.spacing[2])}px;` +
    `border:1px solid ${isStrong ? scheme.fill : scheme.edge};border-radius:${String(tokens.rounded.full)}px;` +
    `background:${isStrong ? scheme.fill : scheme.raised};color:${isStrong ? scheme.onFill : scheme.ink};` +
    `font:${String(tiny.fontWeight)} 1em/1 "${tiny.fontFamily}";` +
    'font-variant-numeric:tabular-nums;'
  );
}
