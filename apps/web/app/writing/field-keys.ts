import { undoInputRule } from 'prosemirror-inputrules';
import type { EditorState, Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { dispatched, type FieldActions } from './field-actions';
import { repeats } from './field-caret';
import {
  deleteAhead,
  deleteMarked,
  deleteNext,
  isInList,
  leaveList,
  splitLine,
} from './text-commands';
import { lookKey, writingKey, type WritingKey } from './writing-keys';
import { edgeKey, isUndo, joinLines, startsWriting } from './written-keys';

/** Returns whether the key has done something. Otherwise the browser handles it. */
export function pressKey(view: EditorView, event: KeyboardEvent, actions: FieldActions): boolean {
  if (event.isComposing) return false;
  if (asksForTools(event, actions)) {
    actions.options.onAsk('tools');
    return true;
  }
  const key = writingKey(event) ?? edgeKey(event, view);
  if (key !== null) return leadOn(view, key, actions);
  if (isUndo(event)) {
    revert(event.shiftKey ? 'redo' : 'undo', actions);
    return true;
  }
  const wanted = lookKey(event);
  if (wanted === null) return writeKey(view, event, actions);
  if (wanted !== 'link') actions.look(view, wanted);
  else if (actions.offers('link')) actions.options.onAsk('link');
  return true;
}

function revert(direction: 'undo' | 'redo', { options }: FieldActions): void {
  if (!options.onRevert(direction)) options.document.inputs[direction]();
}

/** Among other content of the page no bar belongs to the field, and the key leads to the next area. */
function asksForTools({ key, shiftKey }: KeyboardEvent, { options }: FieldActions): boolean {
  return key === 'F6' && !shiftKey && !options.isInFlow;
}

/** While the field waits, everything that does not begin a text is a command for the board. */
export function pressWaitingKey(event: KeyboardEvent, actions: FieldActions): boolean {
  if (!actions.isWaiting) return false;
  const isOpening = event.key === 'Enter' || event.key === 'F2';
  if (isOpening) event.preventDefault();
  if (!isOpening && !startsWriting(event)) return true;
  actions.start();
  return isOpening;
}

/** In a list, Tab changes the level instead of leading to another field. An older title can hold one. */
export function changesLevel(state: EditorState, key: WritingKey, offersLists: boolean): boolean {
  return offersLists && (key === 'next_right' || key === 'previous') && isInList(state);
}

function leadOn(view: EditorView, key: WritingKey, actions: FieldActions): boolean {
  if (!changesLevel(view.state, key, actions.offers('list'))) return actions.options.onKey(key);
  actions.command(view, { type: key === 'previous' ? 'outdent' : 'indent' });
  return true;
}

function writeKey(view: EditorView, event: KeyboardEvent, actions: FieldActions): boolean {
  const { key } = event;
  if (key === 'Backspace' || key === 'Delete') {
    const isWord = event.altKey || event.ctrlKey || event.metaKey;
    return dispatched(view, deleted(view.state, key, isWord)) || repeats(view, event);
  }
  if (repeats(view, event)) return true;
  if (key === 'Enter') return breakLine(view, event, actions);
  // The browser then only has to insert the character.
  if (key === ' ' || startsWriting(event)) dispatched(view, deleteAhead(view.state, key));
  return false;
}

/** In a list it always begins the next item. A title has no second line to begin. */
function breakLine(view: EditorView, event: KeyboardEvent, actions: FieldActions): boolean {
  if (actions.options.isOneLine) return event.shiftKey || actions.options.onKey('leave');
  if (!event.shiftKey && !isInList(view.state) && actions.options.onKey('enter')) return true;
  return dispatched(view, splitLine(view.state));
}

/** `null` leaves the key to the browser. */
function deleted(
  state: EditorState,
  key: 'Backspace' | 'Delete',
  isWord: boolean,
): Transaction | null {
  const marked = deleteMarked(state);
  if (marked !== null) return marked;
  // Firefox does nothing if the character stands in the next line on the screen.
  if (key === 'Delete') return joinLines(state, 1) ?? (isWord ? null : deleteNext(state));
  return signBack(state) ?? leaveList(state) ?? joinLines(state, -1);
}

/** Brings back the typed sign that has just become a list. */
export function signBack(state: EditorState): Transaction | null {
  const undone: Transaction[] = [];
  undoInputRule(state, (transaction) => {
    undone.push(transaction);
  });
  return undone[0] ?? null;
}
