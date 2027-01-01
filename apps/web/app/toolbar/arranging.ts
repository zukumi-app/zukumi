import { arranged } from './arranging-order';
import { toolCommands } from './chosen-tools';
import { ToolMover, type Outcome } from './tool-mover';

/** How long a finger rests on a tool before it can move it. */
const longPress = 500;
/** Pixels a finger may tremble meanwhile. */
const tremble = 8;
/** Pixels from which a press becomes a drag. */
const threshold = 5;

export interface ArrangingOptions {
  /** The bar and what opens beside it. */
  readonly area: HTMLElement;
  /** All tools of the choice in their order, also those that do not show on this board. */
  readonly chosen: () => readonly string[];
  readonly change: (tools: readonly string[]) => void;
  /** Keeps a bar that hides while somebody arranges it. */
  readonly hold: (isHeld: boolean) => void;
}

interface Press {
  readonly item: HTMLElement;
  readonly name: string;
  readonly pointer: number;
  readonly x: number;
  readonly y: number;
  readonly isTouch: boolean;
  isArranging: boolean;
  mover: ToolMover | null;
  outcome: Outcome | undefined;
}

const barOf = (item: HTMLElement) => item.closest<HTMLElement>('[role=toolbar]');
const itemsIn = (bar: HTMLElement) => [...bar.querySelectorAll<HTMLElement>('[data-tool]')];
const nameOf = (item: HTMLElement): string | undefined =>
  toolCommands.find(({ action }) => action.tool === item.dataset['tool'])?.name;

function pressOf(event: PointerEvent): Press | null {
  if (event.button !== 0 || !event.isPrimary || !(event.target instanceof Element)) return null;
  const item = event.target.closest<HTMLElement>('[data-tool]');
  const name = item === null ? undefined : nameOf(item);
  if (item === null || name === undefined) return null;
  return {
    item,
    name,
    pointer: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    isTouch: event.pointerType === 'touch',
    isArranging: false,
    mover: null,
    outcome: undefined,
  };
}

class Arranging {
  readonly #options: ArrangingOptions;
  #press: Press | null = null;
  #resting: ReturnType<typeof setTimeout> | undefined;
  #isOver = false;
  /** The click that follows belongs to what has just been arranged. */
  #ignoresClick = false;

  constructor(options: ArrangingOptions) {
    this.#options = options;
  }

  listen(signal: AbortSignal): void {
    const { area } = this.#options;
    const early = { capture: true, signal };
    area.addEventListener('pointerdown', this.#onPointerdown, early);
    area.addEventListener('pointermove', this.#onPointermove, early);
    area.addEventListener('pointerup', this.#onPointerup, early);
    area.addEventListener('pointercancel', this.end, early);
    area.addEventListener('pointerleave', this.#onPointerleave, { signal });
    area.addEventListener('click', this.#onClick, early);
    area.addEventListener('contextmenu', this.#onContextmenu, early);
    area.addEventListener('touchmove', this.#onTouchmove, { ...early, passive: false });
    globalThis.addEventListener('keydown', this.#onKeydown, early);
    globalThis.addEventListener('keyup', this.#onKeyup, early);
    globalThis.addEventListener('blur', this.end, { signal });
  }

  readonly end = (): void => {
    clearTimeout(this.#resting);
    this.#press?.mover?.end();
    if (this.#press?.isArranging === true) this.#options.hold(false);
    this.#press = null;
    this.#mark(false);
  };

  #mark(isMarked: boolean): void {
    this.#options.area.toggleAttribute('data-arranging', isMarked);
  }

  #begin(press: Press): void {
    press.isArranging = true;
    this.#ignoresClick = true;
    this.#options.hold(true);
    this.#mark(true);
  }

  readonly #onPointerdown = (event: PointerEvent): void => {
    this.#ignoresClick = false;
    const press = pressOf(event);
    if (press === null) return;
    this.end();
    if (event.altKey) {
      event.preventDefault();
      event.stopPropagation();
      press.item.setPointerCapture(press.pointer);
      this.#press = press;
      this.#begin(press);
    } else if (press.isTouch) {
      this.#press = press;
      this.#resting = setTimeout(() => {
        this.#begin(press);
      }, longPress);
    }
  };

  readonly #onPointermove = (event: PointerEvent): void => {
    const press = this.#press;
    if (press === null) {
      this.#isOver = true;
      this.#mark(event.altKey);
    } else if (event.pointerId === press.pointer) {
      this.#move(press, event);
    }
  };

  #move(press: Press, event: PointerEvent): void {
    const way = { x: event.clientX - press.x, y: event.clientY - press.y };
    const distance = Math.hypot(way.x, way.y);
    if (!press.isArranging) {
      if (distance > tremble) this.end();
      return;
    }
    event.stopPropagation();
    const bar = barOf(press.item);
    if (bar === null || (press.mover === null && distance < threshold)) return;
    press.mover ??= new ToolMover(bar, itemsIn(bar), press.item, press.name !== 'select');
    press.outcome = press.mover.follow(way);
  }

  readonly #onPointerup = (event: PointerEvent): void => {
    const press = this.#press;
    if (press?.pointer !== event.pointerId) return;
    this.end();
    if (press.isArranging) this.#finish(press, event);
  };

  #finish({ item, name, mover, outcome, isTouch }: Press, event: PointerEvent): void {
    const bar = barOf(item);
    if (bar === null) {
      this.#include(name, event);
    } else if (outcome === null || (mover === null && !isTouch)) {
      // A finger that only rested has changed its mind.
      this.#remove(name);
    } else if (outcome !== undefined) {
      const shown = itemsIn(bar).flatMap((other) => nameOf(other) ?? []);
      this.#save(arranged(this.#options.chosen(), shown, name, outcome));
    }
  }

  #include(name: string, { clientX, clientY }: PointerEvent): void {
    const { area, chosen } = this.#options;
    const isStillThere = area.contains(document.elementFromPoint(clientX, clientY));
    if (isStillThere && !chosen().includes(name)) this.#save([...chosen(), name]);
  }

  #remove(name: string): void {
    if (name !== 'select') this.#save(this.#options.chosen().filter((other) => other !== name));
  }

  #save(tools: readonly string[]): void {
    if (tools.join() !== this.#options.chosen().join()) this.#options.change(tools);
  }

  readonly #onPointerleave = (): void => {
    this.#isOver = false;
    if (this.#press === null) this.#mark(false);
  };

  readonly #onClick = (event: MouseEvent): void => {
    // One from the keyboard is always meant.
    if (!this.#ignoresClick || event.detail === 0) return;
    event.preventDefault();
    event.stopPropagation();
  };

  /** A long press also asks for the menu of the browser. */
  readonly #onContextmenu = (event: Event): void => {
    if (this.#press?.isTouch === true) event.preventDefault();
  };

  /** The bar would scroll below the finger. */
  readonly #onTouchmove = (event: Event): void => {
    if (this.#press?.isArranging === true && event.cancelable) event.preventDefault();
  };

  readonly #onKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.#press?.isArranging === true) {
      event.preventDefault();
      event.stopPropagation();
      this.end();
    } else if (event.key === 'Alt' && this.#press === null) {
      this.#mark(this.#isOver);
    }
  };

  readonly #onKeyup = (event: KeyboardEvent): void => {
    if (event.key !== 'Alt') return;
    // Some browsers would open their menu.
    if (this.#ignoresClick) event.preventDefault();
    if (this.#press === null) this.#mark(false);
  };
}

/**
 * Lets people arrange the toolbar right where it is, with Alt held or a finger resting on a tool. It hears
 * of everything before the tools do, so without either they work as usual. Returns how to stop.
 */
export function startArranging(options: ArrangingOptions): () => void {
  const stopped = new AbortController();
  const arranging = new Arranging(options);
  arranging.listen(stopped.signal);
  return () => {
    arranging.end();
    stopped.abort();
  };
}
