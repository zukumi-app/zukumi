import { comesOff, followed, placeAt, shiftOf } from './arranging-order';

interface Way {
  readonly x: number;
  readonly y: number;
}

/** Where a tool would end up if it were let go now. `null` takes it off the bar. */
export type Outcome = number | null;

/**
 * Shows a tool on its way along the bar, while the others make room. A copy follows the pointer, because
 * the bar cuts off whatever leaves it.
 */
export class ToolMover {
  readonly #items: readonly HTMLElement[];
  readonly #from: number;
  readonly #copy: HTMLElement;
  readonly #isUpright: boolean;
  readonly #mayLeave: boolean;
  /** Along the bar everything counts in reading direction. */
  readonly #sign: 1 | -1;
  readonly #centers: readonly number[];
  readonly #step: number;

  constructor(
    bar: HTMLElement,
    items: readonly HTMLElement[],
    item: HTMLElement,
    mayLeave: boolean,
  ) {
    const { direction, columnGap } = getComputedStyle(bar);
    this.#items = items;
    this.#from = items.indexOf(item);
    this.#mayLeave = mayLeave;
    this.#isUpright = bar.getAttribute('aria-orientation') === 'vertical';
    this.#sign = direction === 'rtl' && !this.#isUpright ? -1 : 1;
    this.#centers = items.map((each) => {
      const box = each.getBoundingClientRect();
      return this.#sign * (this.#isUpright ? box.y + box.height / 2 : box.x + box.width / 2);
    });
    const box = item.getBoundingClientRect();
    this.#step = (this.#isUpright ? box.height : box.width) + Number.parseFloat(columnGap);
    this.#copy = copyOf(item, box);
    bar.append(this.#copy);
    item.style.visibility = 'hidden';
  }

  /** Follows the pointer and says what letting go would do. */
  follow(way: Way): Outcome {
    const [along, across] = this.#isUpright ? [way.y, way.x] : [way.x, way.y];
    const isOff = this.#mayLeave && comesOff(across);
    const inBar = this.#withinBar(along);
    const place = isOff ? null : this.#placeAfter(inBar);
    this.#makeRoom(place ?? this.#items.length - 1);
    this.#copy.style.translate = this.#at(isOff ? along : inBar, followed(across, this.#mayLeave));
    this.#copy.style.opacity = isOff ? '0.5' : '1';
    return place;
  }

  /** The way along the bar, which ends at the first and at the last tool. */
  #withinBar(along: number): number {
    const own = this.#centers[this.#from] ?? 0;
    const center = Math.max(own + this.#sign * along, Math.min(...this.#centers));
    return this.#sign * (Math.min(center, Math.max(...this.#centers)) - own);
  }

  #placeAfter(along: number): number {
    const own = this.#centers[this.#from] ?? 0;
    return placeAt(own + this.#sign * along, this.#centers.toSpliced(this.#from, 1));
  }

  #makeRoom(place: number): void {
    for (const [index, item] of this.#items.entries()) {
      const shift = this.#sign * this.#step * shiftOf(index, this.#from, place);
      item.style.translate = this.#at(shift, 0);
    }
  }

  end(): void {
    this.#copy.remove();
    for (const item of this.#items) {
      item.style.translate = '';
      item.style.visibility = '';
    }
  }

  #at(along: number, across: number): string {
    const [x, y] = this.#isUpright ? [across, along] : [along, across];
    return `${String(x)}px ${String(y)}px`;
  }
}

function copyOf(item: HTMLElement, { x, y, width, height }: DOMRect): HTMLElement {
  const copy = document.createElement('div');
  copy.className = item.className;
  copy.append(...[...item.childNodes].map((node) => node.cloneNode(true)));
  for (const { name } of item.attributes) {
    // Keeps the look, but is neither a tool nor a button itself.
    if (name.startsWith('data-v-')) copy.setAttribute(name, '');
  }
  copy.ariaHidden = 'true';
  Object.assign(copy.style, {
    position: 'fixed',
    left: `${String(x)}px`,
    top: `${String(y)}px`,
    width: `${String(width)}px`,
    height: `${String(height)}px`,
    zIndex: '1',
    margin: '0',
    pointerEvents: 'none',
    background: 'var(--zk-color-raised)',
    boxShadow: 'var(--shadow-above)',
  });
  return copy;
}
