import { tokens } from '@zukumi/design';
import type { Id, Point, Rect } from '@zukumi/model';
import type { Badge, Theme } from '../contract.ts';
import type { Size } from '../geometry.ts';
import { SMALLEST_READABLE } from '../render/text-atlas.ts';
import { fontStack } from '../text/index.ts';
import { badgeHeight as HEIGHT } from './badge-place.ts';
import type { Sign } from './sign.ts';

const GAP = String(tokens.spacing[1]);
/** Plates may reach beyond a small object, so it may lie this far outside. */
const REACH = 240;
/** CSS pixels. Lower plates would only be specks. */
const LOWEST_PLATE = 6;

interface Row {
  readonly sign: Sign;
  look: string;
}

/** Short texts at the lower corners of objects, such as votes or reactions. */
export class Badges {
  readonly #layer: Sign;
  readonly #rows = new Map<Id, Row>();

  constructor(layer: Sign) {
    this.#layer = layer;
  }

  /** Several at the same corner stand in a row, in the given order. */
  update(badges: readonly Badge[], theme: Theme): void {
    const byObject = Map.groupBy(badges, ({ object }) => object);
    for (const [object, { sign }] of this.#rows) {
      if (byObject.has(object)) continue;
      sign.element.remove();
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
      row.sign.clear();
      for (const corner of ['left', 'right'] as const) {
        const shown = corners.get(corner);
        if (shown !== undefined) addPlates(row.sign, corner, shown, theme);
      }
    }
  }

  /** Follows the objects in place and size without turning. Unreadable texts leave empty plates. */
  place(
    rectOf: (object: Id) => Rect | null,
    toScreen: (point: Point) => Point,
    { size, zoom }: { readonly size: Size; readonly zoom: number },
    insetOf: (object: Id) => number,
  ): void {
    const { fontSize } = tokens.typography.tiny;
    const isReadable = fontSize * zoom >= SMALLEST_READABLE;
    for (const [object, { sign }] of this.#rows) {
      const { element } = sign;
      const rect = rectOf(object);
      const place = rect === null ? null : visiblePlace(rect, toScreen, size, zoom);
      element.style.display = place === null ? 'none' : 'flex';
      if (rect === null || place === null) continue;
      const top = place.lowerEdge - insetOf(object) * zoom;
      element.style.width = `${String(rect.width)}px`;
      element.style.fontSize = isReadable ? `${String(fontSize)}px` : '0';
      element.style.transform = `translate(${place.left.toFixed(1)}px, ${top.toFixed(1)}px) scale(${String(zoom)})`;
    }
  }

  /** As wide as the object. Without room for both corners the right one moves on to the right. */
  #create(object: Id): Row {
    const sign = this.#layer.add(
      `position:absolute;top:0;left:0;transform-origin:0 0;gap:${GAP}px;`,
    );
    const row = { sign, look: '' };
    this.#rows.set(object, row);
    return row;
  }
}

function addPlates(
  row: Sign,
  corner: Badge['corner'],
  badges: readonly Badge[],
  theme: Theme,
): void {
  const plates = row.add(
    `display:flex;flex:none;gap:${GAP}px;${corner === 'right' ? 'margin-left:auto;' : ''}`,
  );
  for (const { text, isStrong } of badges) {
    plates.add(plateStyle(theme, isStrong)).element.textContent = text;
  }
}

/** Where the plates of an object belong, null if nobody would see them there. */
function visiblePlace(
  { x, y, width, height }: Rect,
  toScreen: (point: Point) => Point,
  size: Size,
  zoom: number,
): { readonly left: number; readonly lowerEdge: number } | null {
  const [reach, plate] = [REACH * zoom, HEIGHT * zoom];
  if (plate < LOWEST_PLATE) return null;
  const from = toScreen({ x, y });
  const to = toScreen({ x: x + width, y: y + height });
  const isVisible =
    to.x > -reach && to.y > -plate && from.x < size.width + reach && to.y < size.height + plate;
  return isVisible ? { left: from.x, lowerEdge: to.y } : null;
}

function plateStyle(theme: Theme, isStrong: boolean): string {
  const scheme = tokens.colors[theme];
  const { tiny } = tokens.typography;
  return (
    'box-sizing:border-box;display:grid;place-items:center;white-space:nowrap;' +
    `min-width:${String(HEIGHT)}px;height:${String(HEIGHT)}px;padding:0 ${String(tokens.spacing[2])}px;` +
    `border:1px solid ${isStrong ? scheme.fill : scheme.edge};border-radius:${String(tokens.rounded.full)}px;` +
    `background:${isStrong ? scheme.fill : scheme.raised};color:${isStrong ? scheme.onFill : scheme.ink};` +
    `font:${String(tiny.fontWeight)} 1em/1 ${fontStack(tiny.fontFamily)};` +
    'font-variant-numeric:tabular-nums;'
  );
}
