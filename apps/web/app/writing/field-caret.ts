import { TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { Caret } from './text-field-contract';
import { caretStep, marksAll, type CaretStep } from './writing-keys';

/** Puts the caret there and leaves the focus where it is. */
export function placeCaret(editor: EditorView, parent: HTMLElement, caret: Caret): void {
  const { doc, tr } = editor.state;
  const box = parent.getBoundingClientRect();
  const found =
    typeof caret === 'string'
      ? null
      : editor.posAtCoords({ left: caret.x + box.left, top: caret.y + box.top });
  const selection =
    found === null
      ? TextSelection[caret === 'start' ? 'atStart' : 'atEnd'](doc)
      : TextSelection.near(doc.resolve(found.pos));
  editor.dispatch(tr.setSelection(selection));
}

/** The browser itself does nothing with a key that a script repeats. */
export function repeats(editor: EditorView, event: KeyboardEvent): boolean {
  return !event.isTrusted && moveCaret(editor, event);
}

/** Does what the browser does with a key for the caret. Says whether it was one. */
export function moveCaret(editor: EditorView, event: KeyboardEvent): boolean {
  const { selection, tr, doc } = editor.state;
  if (marksAll(event)) {
    const whole = TextSelection.between(doc.resolve(0), doc.resolve(doc.content.size));
    editor.dispatch(tr.setSelection(whole));
    return true;
  }
  const step = caretStep(event);
  if (step === null) return false;
  if (step.erases && !selection.empty) editor.dispatch(tr.deleteSelection());
  else takeStep(editor, step);
  return true;
}

/** Only the browser knows where words and lines end. */
function takeStep(editor: EditorView, step: CaretStep): void {
  const { tr, doc } = editor.state;
  const shown = globalThis.getSelection();
  if (shown === null) return;
  shown.modify(step.erases ? 'extend' : step.alter, step.direction, step.granularity);
  const { anchorNode, anchorOffset, focusNode, focusOffset } = shown;
  if (anchorNode === null || focusNode === null) return;
  const anchor = editor.posAtDOM(anchorNode, anchorOffset);
  const head = editor.posAtDOM(focusNode, focusOffset);
  tr.setSelection(TextSelection.between(doc.resolve(anchor), doc.resolve(head)));
  editor.dispatch(step.erases ? tr.deleteSelection() : tr);
}
