import type { TextCommand } from './text-commands';

export const edges = ['up', 'down', 'left', 'right'] as const;

/** An arrow at the edge of a text, where the caret cannot go any further. */
export type EdgeKey = (typeof edges)[number];

const arrows: ReadonlyMap<string, EdgeKey> = new Map([
  ['ArrowUp', 'up'],
  ['ArrowDown', 'down'],
  ['ArrowLeft', 'left'],
  ['ArrowRight', 'right'],
]);

/** `enter` leads on only in a mind map, everywhere else it begins a new line. */
export type WritingKey = 'leave' | 'enter' | 'next_right' | 'next_below' | 'previous' | EdgeKey;

export type Key = Pick<
  KeyboardEvent,
  | 'key'
  | 'code'
  | 'ctrlKey'
  | 'metaKey'
  | 'shiftKey'
  | 'altKey'
  | 'isComposing'
  | 'getModifierState'
>;

export function writingKey(event: Key): WritingKey | null {
  if (event.key === 'Escape') return 'leave';
  if (event.key === 'Tab' && !hasMod(event) && !event.altKey) {
    return event.shiftKey ? 'previous' : 'next_right';
  }
  return event.key === 'Enter' && hasMod(event) && !event.altKey ? 'next_below' : null;
}

export function plainArrow(event: Key): EdgeKey | null {
  if (hasMod(event) || event.altKey || event.shiftKey) return null;
  return arrows.get(event.key) ?? null;
}

export function leadsBack(key: EdgeKey): boolean {
  return key === 'up' || key === 'left';
}

/** The same in a plain field, as far as that can tell. Lines that only wrap count as one. */
export function plainEdgeKey(
  event: Key,
  {
    value,
    selectionStart,
    selectionEnd,
  }: Pick<HTMLTextAreaElement, 'value' | 'selectionStart' | 'selectionEnd'>,
): EdgeKey | null {
  const key = plainArrow(event);
  if (key === null || selectionStart !== selectionEnd) return null;
  const [before, after] = [value.slice(0, selectionStart), value.slice(selectionStart)];
  const between = leadsBack(key) ? before : after;
  const isAtEdge = key === 'up' || key === 'down' ? !between.includes('\n') : between === '';
  return isAtEdge ? key : null;
}

/** What a key does to the caret, in the words of the browser. */
export interface CaretStep {
  readonly alter: 'move' | 'extend';
  readonly direction: 'backward' | 'forward';
  readonly granularity: 'character' | 'word' | 'line' | 'lineboundary';
  /** Takes away what lies between instead. */
  readonly erases: boolean;
}

const backwards = ['ArrowLeft', 'ArrowUp', 'Home', 'Backspace'];

const forwards = ['ArrowRight', 'ArrowDown', 'End', 'Delete'];

function granularityOf({ key, metaKey, ctrlKey, altKey }: Key): CaretStep['granularity'] {
  if (key === 'Home' || key === 'End') return 'lineboundary';
  if (key === 'ArrowUp' || key === 'ArrowDown') return 'line';
  if (metaKey) return 'lineboundary';
  return ctrlKey || altKey ? 'word' : 'character';
}

export function caretStep(event: Key): CaretStep | null {
  const { key } = event;
  const isBackward = backwards.includes(key);
  if (!isBackward && !forwards.includes(key)) return null;
  const erases = key === 'Backspace' || key === 'Delete';
  return {
    alter: event.shiftKey && !erases ? 'extend' : 'move',
    direction: isBackward ? 'backward' : 'forward',
    granularity: granularityOf(event),
    erases,
  };
}

/** Marks the whole text, which a plain field can only do with what it has itself. */
export function marksAll(event: Key): boolean {
  return hasMod(event) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'a';
}

const plainLookKeys: Readonly<Record<string, TextCommand>> = {
  b: { type: 'bold' },
  i: { type: 'italic' },
  u: { type: 'underline' },
};

/** Together with Shift. Digits go by their place, because Shift makes other characters of them. */
const shiftedLookKeys: Readonly<Record<string, TextCommand>> = {
  KeyX: { type: 'strike' },
  Digit7: { type: 'list', list: 'number' },
  Digit8: { type: 'list', list: 'bullet' },
  Digit9: { type: 'list', list: 'check' },
};

/** What a key does to the look of the text. A link still needs its address. */
export function lookKey(event: Key): TextCommand | 'link' | null {
  if (!hasMod(event) || event.getModifierState('AltGraph')) return null;
  if (event.altKey) return event.key === 'Enter' ? { type: 'tick' } : null;
  if (event.shiftKey) return shiftedLookKeys[event.code] ?? null;
  const key = event.key.toLowerCase();
  return key === 'k' ? 'link' : (plainLookKeys[key] ?? null);
}

export function hasMod({ ctrlKey, metaKey }: Key): boolean {
  return ctrlKey || metaKey;
}
