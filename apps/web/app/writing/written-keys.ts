import type { ResolvedPos } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { isViewKey } from '../keyboard/shortcuts';
import type { TextCommand } from './text-commands';
import { edges, type EdgeKey, type WritingKey, type Key, plainArrow, hasMod } from './writing-keys';

/** An arrow that would lead out of the text. */
export function edgeKey(
  event: Key,
  view: Pick<EditorView, 'state' | 'endOfTextblock'>,
): EdgeKey | null {
  const key = plainArrow(event);
  if (key === null) return null;
  const { selection, doc } = view.state;
  if (!selection.empty || !view.endOfTextblock(key)) return null;
  const outermost = leadsBack(key, selection.$from) ? 0 : doc.childCount - 1;
  return selection.$from.index(0) === outermost ? key : null;
}

/** At the side of a line, the end the caret stands at tells which way the text runs. */
function leadsBack(key: EdgeKey, { parent, parentOffset }: ResolvedPos): boolean {
  if (key === 'up' || key === 'down') return key === 'up';
  const { size } = parent.content;
  if (size > 0 && (parentOffset === 0 || parentOffset === size)) return parentOffset === 0;
  return key === 'left';
}

export function isEdgeKey(key: WritingKey): key is EdgeKey {
  return edges.some((edge) => edge === key);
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
  const isCharacter = Array.from(event.key).length === 1 && event.key !== ' ';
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
