import type { BoardObject, Id, Rect } from '@zukumi/model';
import type { EngineLabels } from '../contract.ts';
import { inReadingOrder, type Placed } from '../scene/reading-order.ts';
import { createElement } from './elements.ts';

export interface MirroredObject extends Placed {
  readonly object: BoardObject;
}

/** Up to here every visible object has an element. */
const MOST_ELEMENTS = 300;
const VISUALLY_HIDDEN =
  'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;';

/**
 * The objects as elements, for everyone who cannot see the canvas. It is brought up to date while
 * nothing else happens; only the focus does not wait.
 */
export class Mirror {
  readonly #root: HTMLElement;
  readonly #list: HTMLElement;
  readonly #total: HTMLElement;
  readonly #elements = new Map<Id, HTMLElement>();

  /** Screen readers can move the focus to an object themselves, without any key the board hears. */
  constructor(root: HTMLElement, onFocus: (object: Id) => void) {
    this.#root = root;
    const document = root.ownerDocument;
    this.#total = createElement(document, VISUALLY_HIDDEN);
    this.#list = createElement(document, 'position:absolute;inset:0;pointer-events:none;');
    root.append(this.#total, this.#list);
    this.#list.addEventListener('focusin', ({ target }) => {
      const id = objectOf(target);
      if (id !== null) onFocus(id);
    });
  }

  /** Shows the visible objects, or the surroundings of the focus if there are too many. */
  update(
    visible: readonly MirroredObject[],
    focus: MirroredObject | null,
    selection: ReadonlySet<Id>,
    labels: EngineLabels,
    toScreen: (rect: Rect) => Rect,
  ): void {
    const listed = new Map([...visible, ...(focus === null ? [] : [focus])].map((o) => [o.id, o]));
    const ordered = inReadingOrder(listed.values());
    const shown = aroundFocus(ordered, focus?.id ?? null);
    const isPart = shown.length < ordered.length;
    this.#total.textContent = isPart ? labels.total(ordered.length) : '';

    const kept = new Set(shown.map(({ id }) => id));
    for (const [id, element] of this.#elements) {
      if (kept.has(id)) continue;
      element.remove();
      this.#elements.delete(id);
    }
    let previous: Element | null = null;
    for (const entry of shown) {
      const element = this.#describe(entry, selection.has(entry.id), labels, toScreen);
      const expected: Element | null =
        previous === null ? this.#list.firstElementChild : previous.nextElementSibling;
      // Moving an element takes the focus away from it, so only what is out of order moves.
      if (entry.id === focus?.id && element.isConnected) this.#makeWay(expected, element);
      else if (expected !== element) this.#list.insertBefore(element, expected);
      previous = element;
    }
  }

  /** Takes everything before an element behind it, so that it does not move itself. */
  #makeWay(first: Element | null, element: Element): void {
    for (let next = first; next !== null && next !== element;) {
      const following: Element | null = next.nextElementSibling;
      this.#list.append(next);
      next = following;
    }
  }

  /** Moves the focus of the document to an object, or to the canvas itself. */
  focus(
    entry: MirroredObject | null,
    isSelected: boolean,
    labels: EngineLabels,
    toScreen: (rect: Rect) => Rect,
  ): void {
    if (entry === null) {
      this.#root.focus({ preventScroll: true });
      return;
    }
    const element = this.#describe(entry, isSelected, labels, toScreen);
    if (!element.isConnected) this.#list.append(element);
    element.focus({ preventScroll: true });
  }

  #describe(
    entry: MirroredObject,
    isSelected: boolean,
    labels: EngineLabels,
    toScreen: (rect: Rect) => Rect,
  ): HTMLElement {
    const element =
      this.#elements.get(entry.id) ??
      createElement(this.#root.ownerDocument, 'position:absolute;outline:none;', {
        role: 'group',
        tabindex: '-1',
        'data-object': entry.id,
      });
    this.#elements.set(entry.id, element);
    const label = labels.describe(entry.object);
    if (element.getAttribute('aria-label') !== label) element.setAttribute('aria-label', label);
    if (isSelected) element.setAttribute('aria-current', 'true');
    else element.removeAttribute('aria-current');
    place(element, toScreen(entry.rect));
    return element;
  }
}

/** The object an element stands for. */
export function objectOf(target: EventTarget | null): Id | null {
  // Only elements are the target of these events.
  return (target as Element | null)?.getAttribute('data-object') ?? null;
}

function aroundFocus(
  ordered: readonly MirroredObject[],
  focus: Id | null,
): readonly MirroredObject[] {
  if (ordered.length <= MOST_ELEMENTS) return ordered;
  const index = Math.max(
    0,
    ordered.findIndex(({ id }) => id === focus),
  );
  const start = Math.min(Math.max(0, index - MOST_ELEMENTS / 2), ordered.length - MOST_ELEMENTS);
  // Both neighbours in full, and the object in between.
  return ordered.slice(start, start + MOST_ELEMENTS + 1);
}

function place(element: HTMLElement, { x, y, width, height }: Rect): void {
  const style = [
    `left:${x.toFixed(0)}px`,
    `top:${y.toFixed(0)}px`,
    `width:${Math.max(1, width).toFixed(0)}px`,
    `height:${Math.max(1, height).toFixed(0)}px`,
  ].join(';');
  if (element.dataset.place === style) return;
  element.dataset.place = style;
  element.style.cssText = `position:absolute;outline:none;${style}`;
}
