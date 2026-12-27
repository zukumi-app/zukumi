/** Pixels the pointer has to move before a press on a tool becomes a drag. */
const threshold = 5;

export interface DragOutListeners {
  onPointerdown(event: PointerEvent): void;
  onPointermove(event: PointerEvent): void;
  onPointerup(): void;
  onPointercancel(): void;
}

/** Tells a click on a tool from a drag that takes an object out of the toolbar. */
export class DragOut<Item> {
  readonly #begin: (item: Item, event: PointerEvent) => void;
  #pressed: { readonly item: Item; readonly x: number; readonly y: number } | null = null;
  #hasDragged = false;

  constructor(begin: (item: Item, event: PointerEvent) => void) {
    this.#begin = begin;
  }

  /** Whether a click right now only ends a drag. The next one means something again, also from a key. */
  get hasDragged(): boolean {
    return this.#hasDragged;
  }

  listenersFor(item: Item): DragOutListeners {
    const release = (): void => {
      this.#pressed = null;
    };
    return {
      onPointerdown: (event) => {
        this.#hasDragged = false;
        if (event.button !== 0) return;
        this.#pressed = { item, x: event.clientX, y: event.clientY };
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

  #move(event: PointerEvent): void {
    const pressed = this.#pressed;
    if (pressed === null) return;
    const distance = Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y);
    if (distance < threshold) return;
    this.#pressed = null;
    this.#hasDragged = true;
    const element = elementOf(event);
    element.releasePointerCapture(event.pointerId);
    this.#awaitEnd(element.ownerDocument);
    this.#begin(pressed.item, event);
  }

  /** The pointer is let go anywhere, and the click that may follow belongs to the same task. */
  #awaitEnd(document: Document): void {
    const end = (): void => {
      setTimeout(() => {
        this.#hasDragged = false;
      });
    };
    for (const type of ['pointerup', 'pointercancel']) {
      document.addEventListener(type, end, { capture: true, once: true });
    }
  }
}

function elementOf(event: PointerEvent): Element {
  // Only elements receive these events.
  return event.target as Element;
}
