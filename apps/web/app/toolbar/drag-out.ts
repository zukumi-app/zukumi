/** Pixels the pointer has to move before a press on a tool becomes a drag. */
const threshold = 5;

/** What a drag needs to know of an event. */
export interface DragOutEvent extends Pick<
  PointerEvent,
  'button' | 'clientX' | 'clientY' | 'pointerId' | 'pointerType'
> {
  readonly target: unknown;
}

/** The direction in which the list around an item scrolls. */
export type ScrollAxis = 'x' | 'y';

interface Press<Item> {
  readonly item: Item;
  readonly x: number;
  readonly y: number;
  readonly scrolls: ScrollAxis | undefined;
}

type CapturingElement = Pick<Element, 'setPointerCapture' | 'releasePointerCapture'> & {
  readonly ownerDocument: EventTarget;
};

export interface DragOutListeners<Sent extends DragOutEvent = PointerEvent> {
  onPointerdown: (event: Sent) => void;
  onPointermove: (event: Sent) => void;
  onPointerup: () => void;
  onPointercancel: () => void;
}

/** Tells a click on a tool from a drag that takes an object out of the toolbar. */
export class DragOut<Item, Sent extends DragOutEvent = PointerEvent> {
  readonly #begin: (item: Item, event: Sent) => void;
  #pressed: Press<Item> | null = null;
  #hasDragged = false;

  constructor(begin: (item: Item, event: Sent) => void) {
    this.#begin = begin;
  }

  /** Whether a click right now only ends a drag. The next one means something again, also from a key. */
  get hasDragged(): boolean {
    return this.#hasDragged;
  }

  /** In a list that scrolls, a finger or a pen moved along it scrolls and takes nothing out. */
  listenersFor(item: Item, scrolls?: ScrollAxis): DragOutListeners<Sent> {
    const release = (): void => {
      this.#pressed = null;
    };
    return {
      onPointerdown: (event) => {
        this.#hasDragged = false;
        if (event.button !== 0) return;
        this.#pressed = { item, x: event.clientX, y: event.clientY, scrolls };
        // A quick drag leaves the button before it hears of the first movement.
        elementOf(event).setPointerCapture(event.pointerId);
      },
      onPointermove: (event) => {
        this.#move(event);
      },
      onPointerup: release,
      onPointercancel: release,
    };
  }

  #move(event: Sent): void {
    const pressed = this.#pressed;
    if (pressed === null) return;
    const way = { x: Math.abs(event.clientX - pressed.x), y: Math.abs(event.clientY - pressed.y) };
    if (Math.hypot(way.x, way.y) < threshold) return;
    this.#pressed = null;
    if (event.pointerType !== 'mouse' && isAlong(pressed.scrolls, way)) return;
    this.#hasDragged = true;
    const element = elementOf(event);
    element.releasePointerCapture(event.pointerId);
    this.#awaitEnd(element.ownerDocument);
    this.#begin(pressed.item, event);
  }

  /** The pointer is let go anywhere, and the click that may follow belongs to the same task. */
  #awaitEnd(document: EventTarget): void {
    const waiting = new AbortController();
    const end = (): void => {
      waiting.abort();
      setTimeout(() => {
        this.#hasDragged = false;
      });
    };
    for (const type of ['pointerup', 'pointercancel']) {
      document.addEventListener(type, end, { capture: true, signal: waiting.signal });
    }
  }
}

function isAlong(axis: ScrollAxis | undefined, { x, y }: Record<ScrollAxis, number>): boolean {
  if (axis === undefined) return false;
  return axis === 'x' ? x >= y : y >= x;
}

function elementOf({ target }: DragOutEvent): CapturingElement {
  if (isElement(target)) return target;
  throw new Error('Only elements receive these events');
}

function isElement(target: unknown): target is CapturingElement {
  return (
    typeof target === 'object' &&
    target !== null &&
    'setPointerCapture' in target &&
    typeof target.setPointerCapture === 'function' &&
    'releasePointerCapture' in target &&
    typeof target.releasePointerCapture === 'function' &&
    'ownerDocument' in target &&
    target.ownerDocument instanceof EventTarget
  );
}
