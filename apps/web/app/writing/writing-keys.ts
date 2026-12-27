import type { EditorState, Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { isViewKey } from '../keyboard/shortcuts';
import type { TextCommand } from './text-commands';

const arrows = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
} as const;
/** An arrow at the edge of a text, where the caret cannot go any further. */
export type EdgeKey = (typeof arrows)[keyof typeof arrows];
/** `enter` leads on only in a mind map, everywhere else it begins a new line. */
export type WritingKey = 'leave' | 'enter' | 'next_right' | 'next_below' | 'previous' | EdgeKey;
type Key = Pick<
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

/** An arrow that would lead out of the text. */
export function edgeKey(event: Key, view: EditorView): EdgeKey | null {
  if (hasMod(event) || event.altKey || event.shiftKey || !(event.key in arrows)) return null;
  const key = arrows[event.key as keyof typeof arrows];
  const { selection, doc } = view.state;
  const line = selection.$from.index(0);
  const isInLastLine = line === (key === 'up' || key === 'left' ? 0 : doc.childCount - 1);
  return selection.empty && isInLastLine && view.endOfTextblock(key) ? key : null;
}

/** The same in a plain field, as far as that can tell. Lines that only wrap count as one. */
export function plainEdgeKey(
  event: Key,
  { value, selectionStart, selectionEnd }: HTMLTextAreaElement,
): EdgeKey | null {
  if (hasMod(event) || event.altKey || event.shiftKey || !(event.key in arrows)) return null;
  if (selectionStart !== selectionEnd) return null;
  const key = arrows[event.key as keyof typeof arrows];
  const [before, after] = [value.slice(0, selectionStart), value.slice(selectionStart)];
  const between = key === 'up' || key === 'left' ? before : after;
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

export function caretStep(event: Key): CaretStep | null {
  const { key } = event;
  const isBackward = backwards.includes(key);
  if (!isBackward && !forwards.includes(key)) return null;
  const erases = key === 'Backspace' || key === 'Delete';
  const reach = event.metaKey
    ? 'lineboundary'
    : event.ctrlKey || event.altKey
      ? 'word'
      : 'character';
  return {
    alter: event.shiftKey && !erases ? 'extend' : 'move',
    direction: isBackward ? 'backward' : 'forward',
    granularity:
      key === 'Home' || key === 'End'
        ? 'lineboundary'
        : key === 'ArrowUp' || key === 'ArrowDown'
          ? 'line'
          : reach,
    erases,
  };
}

/** Marks the whole text, which a plain field can only do with what it has itself. */
export function marksAll(event: Key): boolean {
  return hasMod(event) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'a';
}

export function isEdgeKey(key: WritingKey): key is EdgeKey {
  return Object.values(arrows).some((edge) => edge === key);
}

export function isUndo(event: Key): boolean {
  return hasMod(event) && !event.altKey && event.key.toLowerCase() === 'z';
}

/** As the bar shows them. */
export const lookKeys = {
  bold: ['Mod', 'B'],
  italic: ['Mod', 'I'],
  underline: ['Mod', 'U'],
  strike: ['Mod', 'Shift', 'X'],
  link: ['Mod', 'K'],
  number: ['Mod', 'Shift', '7'],
  bullet: ['Mod', 'Shift', '8'],
  check: ['Mod', 'Shift', '9'],
  tick: ['Mod', 'Alt', 'Enter'],
} as const satisfies Readonly<Record<string, readonly string[]>>;
export type LookKeyName = keyof typeof lookKeys;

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

const lookInputs: Readonly<Record<string, TextCommand>> = {
  formatBold: { type: 'bold' },
  formatItalic: { type: 'italic' },
  formatUnderline: { type: 'underline' },
  formatStrikeThrough: { type: 'strike' },
};

/** The same from a menu of the system, as on touch screens. */
export function lookInput(inputType: string): TextCommand | null {
  return lookInputs[inputType] ?? null;
}

/** A character, a dead key or an input method. Alt and AltGr produce characters too. */
export function startsWriting(event: Key): boolean {
  if (isViewKey(event)) return false;
  if (event.key === 'Dead' || event.key === 'Process') return true;
  const isCharacter = [...event.key].length === 1 && event.key !== ' ';
  const isCommand = (event.ctrlKey || event.metaKey) && !event.getModifierState('AltGraph');
  return isCharacter && !isCommand;
}

/** Removes the line break beside the caret. Browsers differ in what they do there. */
export function joinLines(
  { tr, selection, doc }: EditorState,
  direction: -1 | 1,
): Transaction | null {
  const { $from, empty } = selection;
  const edge = direction === -1 ? 0 : $from.parent.content.size;
  const line = $from.index(0);
  if (!empty || $from.parentOffset !== edge || doc.maybeChild(line + direction) === null)
    return null;
  return tr.join(direction === -1 ? $from.before() : $from.after()).scrollIntoView();
}

function hasMod({ ctrlKey, metaKey }: Key): boolean {
  return ctrlKey || metaKey;
}
