import { Slice } from 'prosemirror-model';
import { TextSelection, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { docFrom, plainContent } from './editor-schema';

/** Goes the way of a key, so that signs for lists work. */
export function typeCharacter(editor: EditorView, character: string): void {
  if (character === '\n') {
    // With Shift it begins a line wherever Enter alone would lead on.
    const enter = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true });
    editor.someProp('handleKeyDown', (handle) => handle(editor, enter));
    return;
  }
  const { from, to } = editor.state.selection;
  const insert = (): Transaction => editor.state.tr.insertText(character);
  const isDone = editor.someProp('handleTextInput', (handle) =>
    handle(editor, from, to, character, insert),
  );
  if (isDone !== true) editor.dispatch(insert());
}

/** Puts text in the place of the selection, in one step. The caret counts from its start. */
export function replaceMarked(
  editor: EditorView,
  text: string,
  caret?: { readonly anchor: number; readonly head: number },
): void {
  const { tr, selection } = editor.state;
  tr.replaceSelection(new Slice(docFrom(plainContent(text)).content, 1, 1));
  if (caret !== undefined) {
    // A new paragraph takes one position more than the line break it stands for.
    const positionOf = (offset: number): number =>
      selection.from + offset + text.slice(0, offset).split('\n').length - 1;
    const [anchor, head] = [positionOf(caret.anchor), positionOf(caret.head)];
    tr.setSelection(TextSelection.create(tr.doc, anchor, head));
  }
  editor.dispatch(tr);
}
