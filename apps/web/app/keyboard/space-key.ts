const tapTime = 250;
const modifiers = ['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'Fn'];

export interface SpaceHandlers {
  hold: (on: boolean) => void;
  tap: (extend: boolean) => void;
  /** Writes a space in the field that is ready. */
  write: () => void;
}

/**
 * The space bar has two meanings: held it is the hand, tapped it selects the focused object, or is
 * a space where a field is ready. Which one it was is only known when it is released.
 */
export class SpaceKey {
  #pressed: { readonly at: number; readonly isForText: boolean } | null = null;
  readonly #handlers: SpaceHandlers;

  constructor(handlers: SpaceHandlers) {
    this.#handlers = handlers;
  }

  press(now: number, isForText: boolean): void {
    if (this.#pressed !== null) return;
    this.#pressed = { at: now, isForText };
    this.#handlers.hold(true);
  }

  /** Fast typists press the next key before they let go of this one. The space comes first. */
  yieldTo(key: string, now: number, hasDragged: boolean): void {
    const pressed = this.#pressed;
    if (pressed?.isForText !== true || key === ' ' || modifiers.includes(key)) return;
    if (!isTap(pressed.at, now, hasDragged)) return;
    this.cancel();
    this.#handlers.write();
  }

  release(now: number, extend: boolean, hasDragged: boolean): void {
    const pressed = this.#pressed;
    if (pressed === null) return;
    this.cancel();
    if (!isTap(pressed.at, now, hasDragged)) return;
    if (pressed.isForText) this.#handlers.write();
    else this.#handlers.tap(extend);
  }

  /** The window has lost the focus, so the release will never be reported. */
  cancel(): void {
    if (this.#pressed === null) return;
    this.#pressed = null;
    this.#handlers.hold(false);
  }
}

function isTap(from: number, until: number, hasDragged: boolean): boolean {
  return until - from < tapTime && !hasDragged;
}
