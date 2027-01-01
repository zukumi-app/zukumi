import type { BoardObject, Id, Language, Rect } from '@zukumi/model';
import type { EngineLabels } from '../contract.ts';
import type { TextPart } from '../kinds/kind-view.ts';
import { later } from '../later/index.ts';
import { inReadingOrder, type Placed } from '../scene/reading-order.ts';
import type { MovableSign, Sign, SignElement } from './sign.ts';

export interface MirroredObject extends Placed {
  readonly object: BoardObject;
}

/** What an element says about its object, and where it lies. */
export interface MirrorLook {
  readonly labels: EngineLabels;
  /** Of the words on the board. */
  readonly language: Language;
  readonly toScreen: (rect: Rect) => Rect;
  /** What a text consists of, null if its name says enough. */
  readonly partsOf: (object: BoardObject) => readonly TextPart[] | null;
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
  readonly #root: Sign;
  readonly #list: Sign;
  readonly #total: SignElement;
  readonly #signs = new Map<Id, MovableSign>();
  readonly #told = new WeakMap<MovableSign, readonly TextPart[]>();
  /** As they lie in the list. */
  #order: MovableSign[] = [];

  /** Screen readers can move the focus to an object themselves, without any key the board hears. */
  constructor(root: Sign, onFocus: (object: Id) => void) {
    this.#root = root;
    this.#total = root.add(VISUALLY_HIDDEN).element;
    this.#list = root.add('position:absolute;inset:0;pointer-events:none;');
    this.#list.element.addEventListener('focusin', ({ target }) => {
      const id = objectOf(target);
      if (id !== null) onFocus(id);
    });
  }

  /** Shows the visible objects, or the surroundings of the focus if there are too many. */
  update(
    visible: readonly MirroredObject[],
    focus: MirroredObject | null,
    selection: ReadonlySet<Id>,
    look: MirrorLook,
  ): void {
    const { labels } = look;
    const listed = new Map([...visible, ...(focus === null ? [] : [focus])].map((o) => [o.id, o]));
    const ordered = inReadingOrder(listed.values());
    const shown = aroundFocus(ordered, focus?.id ?? null);
    const isPart = shown.length < ordered.length;
    this.#total.textContent = isPart ? labels.total(ordered.length) : '';

    this.#dropAllBut(new Set(shown.map(({ id }) => id)));
    for (const [index, entry] of shown.entries()) {
      const sign = this.#describe(entry, selection.has(entry.id), look);
      this.#putAt(index, sign, entry.id === focus?.id);
    }
  }

  #dropAllBut(kept: ReadonlySet<Id>): void {
    for (const [id, sign] of this.#signs) {
      if (kept.has(id)) continue;
      sign.element.remove();
      this.#signs.delete(id);
      this.#order = this.#order.filter((one) => one !== sign);
    }
  }

  /** Moving an element takes the focus away from it, so only what is out of order moves. */
  #putAt(index: number, sign: MovableSign, hasFocus: boolean): void {
    if (this.#order[index] === sign) return;
    if (hasFocus && sign.element.isConnected) this.#makeWay(index, sign);
    else this.#move(sign, index);
  }

  /** Takes everything before an element behind it, so that it does not move itself. */
  #makeWay(index: number, sign: MovableSign): void {
    for (const before of this.#order.slice(index, this.#order.indexOf(sign))) {
      this.#move(before, this.#order.length);
    }
  }

  #move(sign: MovableSign, index: number): void {
    sign.moveTo(index);
    this.#order = this.#order.filter((one) => one !== sign);
    this.#order.splice(index, 0, sign);
  }

  /** Moves the focus of the document to an object, or to the canvas itself. */
  focus(entry: MirroredObject | null, isSelected: boolean, look: MirrorLook): void {
    if (entry === null) {
      this.#root.element.focus({ preventScroll: true });
      return;
    }
    const sign = this.#describe(entry, isSelected, look);
    if (!sign.element.isConnected) this.#move(sign, this.#order.length);
    sign.element.focus({ preventScroll: true });
  }

  #describe(
    entry: MirroredObject,
    isSelected: boolean,
    { labels, language, toScreen, partsOf }: MirrorLook,
  ): MovableSign {
    const sign =
      this.#signs.get(entry.id) ??
      this.#list.createMovable('position:absolute;outline:none;', {
        role: 'group',
        tabindex: '-1',
        'data-object': entry.id,
      });
    this.#signs.set(entry.id, sign);
    const { element } = sign;
    const label = labels.describe(entry.object);
    if (element.getAttribute('aria-label') !== label) element.setAttribute('aria-label', label);
    if (isSelected) element.setAttribute('aria-current', 'true');
    else element.removeAttribute('aria-current');
    this.#tell(sign, isSelected ? partsOf(entry.object) : null, language);
    place(element, toScreen(entry.rect));
    return sign;
  }

  /** Only of a chosen text, because people pass by most of the others. */
  #tell(sign: MovableSign, parts: readonly TextPart[] | null, language: Language): void {
    if ((this.#told.get(sign) ?? null) === parts) return;
    sign.clear();
    this.#told.delete(sign);
    if (parts === null) return;
    later().tellParts(sign, parts, language);
    this.#told.set(sign, parts);
  }
}

/** The object an element stands for. */
export function objectOf(target: object | null): Id | null {
  return isElement(target) ? target.getAttribute('data-object') : null;
}

type Attributed = Pick<SignElement, 'getAttribute'>;

function isElement(target: object | null): target is Attributed {
  return target !== null && 'getAttribute' in target && typeof target.getAttribute === 'function';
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

function place(element: SignElement, { x, y, width, height }: Rect): void {
  const style = [
    `left:${x.toFixed(0)}px`,
    `top:${y.toFixed(0)}px`,
    `width:${Math.max(1, width).toFixed(0)}px`,
    `height:${Math.max(1, height).toFixed(0)}px`,
  ].join(';');
  if (element.dataset['place'] === style) return;
  element.dataset['place'] = style;
  element.style.cssText = `position:absolute;outline:none;${style}`;
}
