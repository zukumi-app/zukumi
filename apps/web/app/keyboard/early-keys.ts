import { nextTick } from 'vue';
import { isViewKey } from './shortcuts';
import { eraseIn, typeInto } from './type-into';

/** Keys pressed before a page could do anything with them. */
export interface EarlyKeys {
  /** What they have written so far. */
  readonly text: string;
  /** Gives them to whatever has the focus, one after the other, and stops listening. */
  replay: () => Promise<void>;
  /** Forgets them and goes on listening. */
  clear: () => void;
  /** Forgets them and stops listening. */
  close: () => void;
}

export interface EarlyKeysOptions {
  readonly isMac: boolean;
  /** Whether a key would mean the page right now, and no field, button or dialog. */
  isFree: () => boolean;
}

/** The events of the keys that are kept back. */
class HeldKeys {
  readonly #events: KeyboardEvent[] = [];
  /** Codes of the keys that went down here. One held since the page before means something else. */
  readonly #down = new Set<string>();

  get presses(): readonly KeyboardEvent[] {
    return this.#events.filter(({ type }) => type === 'keydown');
  }

  isDown(code: string): boolean {
    return this.#down.has(code);
  }

  press(event: KeyboardEvent): void {
    this.#down.add(event.code);
    this.#hold(event);
  }

  release(event: KeyboardEvent): void {
    if (this.#down.delete(event.code)) this.#hold(event);
  }

  /** Hands them over, so that none of them is passed on twice. */
  take(): KeyboardEvent[] {
    return this.#events.splice(0);
  }

  clear(): void {
    this.#events.length = 0;
    this.#down.clear();
  }

  #hold(event: KeyboardEvent): void {
    event.preventDefault();
    event.stopImmediatePropagation();
    this.#events.push(event);
  }
}

/**
 * Keeps every character until the page is ready. Only then is it clear whether it belongs to a text
 * or is a shortcut. All other keys go their usual way.
 */
export function listenForEarlyKeys({ isMac, isFree }: EarlyKeysOptions): EarlyKeys {
  const listening = new AbortController();
  const options = { capture: true, signal: listening.signal } as const;
  const held = new HeldKeys();

  function press(event: KeyboardEvent): void {
    if (event.repeat && !held.isDown(event.code)) return;
    const goesOn = held.presses.length > 0 && isEdit(event);
    if ((isCharacter(event, isMac) || goesOn) && isFree()) held.press(event);
  }
  function release(event: KeyboardEvent): void {
    held.release(event);
  }
  /** A single one chooses the tool for what the pointer does now. */
  function chooseTool(): void {
    if (held.presses.length !== 1) return;
    const tool = held.take();
    held.clear();
    for (const event of tool) pass(event);
  }
  async function replay(): Promise<void> {
    listening.abort();
    for (const event of held.take()) {
      pass(event);
      // A shortcut may open a field, where the rest belongs.
      await nextTick();
    }
  }

  window.addEventListener('keydown', press, options);
  window.addEventListener('keyup', release, options);
  window.addEventListener('pointerdown', chooseTool, options);

  return {
    get text() {
      return held.presses.reduce(written, '');
    },
    replay,
    clear: () => {
      held.clear();
    },
    close: () => {
      listening.abort();
      held.clear();
    },
  };
}

export function isCharacter(event: KeyboardEvent, isMac: boolean): boolean {
  if (event.isComposing || Array.from(event.key).length !== 1 || isViewKey(event)) return false;
  if (event.getModifierState('AltGraph')) return true;
  return !event.ctrlKey && !event.metaKey && (isMac || !event.altKey);
}

/** Belongs to a text that has begun. */
function isEdit({ key, ctrlKey, metaKey, altKey }: KeyboardEvent): boolean {
  return (key === 'Enter' || key === 'Backspace') && !ctrlKey && !metaKey && !altKey;
}

function written(text: string, { key }: KeyboardEvent): string {
  if (key === 'Backspace') return Array.from(text).slice(0, -1).join('');
  return text + (key === 'Enter' ? '\n' : key);
}

/** Does what the browser would have done, because it ignores keys that come from a script. */
function pass(event: KeyboardEvent): void {
  const target = document.activeElement ?? document.body;
  const isLeft = target.dispatchEvent(new KeyboardEvent(event.type, event));
  if (!isLeft || event.type !== 'keydown') return;
  // The key may have led into a field, where the browser would write it.
  const field = document.activeElement;
  if (field?.matches('input, textarea, [contenteditable="true"]') !== true) return;
  if (event.key === 'Backspace') eraseIn(field);
  else typeInto(field, written('', event));
}
