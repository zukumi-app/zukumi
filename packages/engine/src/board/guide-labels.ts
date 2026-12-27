import type { Point } from '@zukumi/model';
import { tokens } from '@zukumi/design';
import type { Palette } from '../render/palette.ts';
import type { Guide } from '../snapping/snap.ts';
import { createElement } from './elements.ts';

/** The length of equal distances, in board units, next to the lines that show them. */
export class GuideLabels {
  readonly #layer: HTMLElement;
  #labels: HTMLElement[] = [];

  constructor(layer: HTMLElement) {
    this.#layer = layer;
  }

  show(guides: readonly Guide[], palette: Palette, toScreen: (point: Point) => Point): void {
    const gaps = guides.filter(({ type }) => type === 'gap');
    if (gaps.length === 0 && this.#labels.length === 0) return;
    for (const label of this.#labels) label.remove();
    this.#labels = gaps.map(({ axis, at, from, to }) => {
      const middle = (from + to) / 2;
      const { x, y } = toScreen(axis === 'x' ? { x: middle, y: at } : { x: at, y: middle });
      const label = createElement(this.#layer.ownerDocument, plateStyle(palette));
      label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) ${SHIFT[axis]}`;
      label.textContent = String(Math.round(to - from));
      return label;
    });
    this.#layer.append(...this.#labels);
  }
}

/** Below a horizontal line, to the right of a vertical one. */
const SHIFT = {
  x: 'translate(-50%, 6px)',
  y: 'translate(8px, -50%)',
} as const;

function plateStyle(palette: Palette): string {
  const { rounded, spacing, typography } = tokens;
  const { fontWeight, fontSize, lineHeight, fontFamily } = typography.tiny;
  return (
    'position:absolute;top:0;left:0;white-space:nowrap;' +
    `padding:0 ${String(spacing[1])}px;border-radius:${String(rounded.full)}px;` +
    `background:${palette.css('selection')};color:${palette.css('canvas')};` +
    `font:${String(fontWeight)} ${String(fontSize)}px/${String(lineHeight)} "${fontFamily}";`
  );
}
