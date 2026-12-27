import { nextTick } from 'vue';
import { isViewKey } from './shortcuts';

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
  isFree(): boolean;
}

/**
 * Keeps every character until the page is ready. Only then is it clear whether it belongs to a text
 * or is a shortcut. All other keys go their usual way.
 */
export function listenForEarlyKeys({ isMac, isFree }: EarlyKeysOptions): EarlyKeys {
  const listening = new AbortController();
  const options = { capture: true, signal: listening.signal } as const;
  const held: KeyboardEvent[] = [];
  /** Codes of the keys that went down here. One held since the page before means something else. */
  const down = new Set<string>();
  const presses = (): KeyboardEvent[] => held.filter(({ type }) => type === 'keydown');

  function hold(event: KeyboardEvent): void {
    event.preventDefault();
    event.stopImmediatePropagation();
    held.push(event);
  }

  function clear(): void {
    held.length = 0;
    down.clear();
  }

  async function replay(): Promise<void> {
    listening.abort();
    for (const event of held.splice(0)) {
      pass(event);
      // A shortcut may open a field, where the rest belongs.
      await nextTick();
    }
  }

  window.addEventListener(
    'keydown',
    (event) => {
      if (event.repeat && !down.has(event.code)) return;
      const isMeant = isCharacter(event, isMac) || (held.length > 0 && isEdit(event));
      if (!isMeant || !isFree()) return;
      down.add(event.code);
      hold(event);
    },
    options,
  );
  window.addEventListener(
    'keyup',
    (event) => {
      if (down.delete(event.code)) hold(event);
    },
    options,
  );
  window.addEventListener(
    'pointerdown',
    () => {
      // A single one chooses the tool for what the pointer does now.
      if (presses().length !== 1) return;
      const [...tool] = held;
      clear();
      for (const event of tool) pass(event);
    },
    options,
  );

  return {
    get text() {
      return presses().reduce(written, '');
    },
    replay,
    clear,
    close: () => {
      listening.abort();
      clear();
    },
  };
}

function isCharacter(event: KeyboardEvent, isMac: boolean): boolean {
  if (event.isComposing || [...event.key].length !== 1 || isViewKey(event)) return false;
  if (event.getModifierState('AltGraph')) return true;
  return !event.ctrlKey && !event.metaKey && (isMac || !event.altKey);
}

/** Belongs to a text that has begun. */
function isEdit({ key, ctrlKey, metaKey, altKey }: KeyboardEvent): boolean {
  return (key === 'Enter' || key === 'Backspace') && !ctrlKey && !metaKey && !altKey;
}

function written(text: string, { key }: KeyboardEvent): string {
  if (key === 'Backspace') return [...text].slice(0, -1).join('');
  return text + (key === 'Enter' ? '\n' : key);
}

/** Does what the browser would have done, because it ignores keys that come from a script. */
function pass(event: KeyboardEvent): void {
  const target = document.activeElement ?? document.body;
  const isLeft = target.dispatchEvent(new KeyboardEvent(event.type, event));
  if (!isLeft || event.type !== 'keydown') return;
  if (!target.matches('input, textarea, [contenteditable="true"]')) return;
  if (event.key === 'Backspace') document.execCommand('delete');
  else document.execCommand('insertText', false, written('', event));
}
