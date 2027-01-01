import type { EditorView } from 'prosemirror-view';
import { openAddress } from './address';
import { dispatched, type FieldActions } from './field-actions';
import { boxAt } from './field-places';
import { linesKey } from './line-plugin';
import { pastedInTitle } from './one-line-plugin';
import { contentOfHtml, ownLine } from './pasted-html';
import { pasted, pastedAsSigns, type Pasted } from './pasting';
import { moveCaret } from './field-caret';
import { typeCharacter } from './typed-text';
import { lookInput } from './written-keys';

/** Never lets the browser insert foreign markup. */
export function paste(view: EditorView, event: ClipboardEvent, actions: FieldActions): true {
  actions.start();
  actions.options.document.inputs.stopCapturing();
  const copied = copiedIn(event);
  if (!actions.offers('switches')) {
    dispatched(view, pastedAsSigns(view.state, copied));
    return true;
  }
  const wanted = actions.options.isOneLine ? pastedInTitle(copied) : copied;
  dispatched(view, pasted(view.state, wanted));
  return true;
}

function copiedIn({ clipboardData }: ClipboardEvent): Pasted {
  const plain = clipboardData?.getData('text/plain') ?? '';
  const html = clipboardData?.getData('text/html') ?? '';
  if (html === '') return { plain, formatted: null };
  // Parsing alone neither loads nor runs anything.
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  const isOwn = body.querySelector(`[${ownLine}]`) !== null;
  return { plain, formatted: contentOfHtml(body), isOwn };
}

/** Emoji, dictation and spelling corrections arrive without a key. */
export function takeInput(view: EditorView, event: InputEvent, actions: FieldActions): boolean {
  if (!event.isTrusted) return takeWritten(view, event, actions);
  if (!actions.isWaiting) {
    const wanted = lookInput(event.inputType);
    if (wanted !== null) actions.command(view, wanted);
    if (event.inputType.startsWith('format')) event.preventDefault();
    return wanted !== null;
  }
  if (event.inputType.startsWith('insert')) {
    actions.start();
    return false;
  }
  event.preventDefault();
  return true;
}

/** Typed before the field was there. It goes the way of the keys, so that it can be undone. */
function takeWritten(view: EditorView, event: InputEvent, actions: FieldActions): boolean {
  event.preventDefault();
  if (actions.isWaiting) actions.start();
  if (event.inputType === 'deleteContentBackward') {
    moveCaret(view, new KeyboardEvent('keydown', { key: 'Backspace' }));
  } else for (const character of event.data ?? '') typeCharacter(view, character);
  return true;
}

/** Ticks the item of a check list whose box has been pressed. */
export function pressBox(view: EditorView, event: MouseEvent, actions: FieldActions): boolean {
  const item = boxAt(view, event);
  if (item === null) return false;
  event.preventDefault();
  const { document, onChecked } = actions.options;
  document.inputs.stopCapturing();
  const isChecked = view.state.doc.nodeAt(item)?.attrs['checked'] === true;
  view.dispatch(view.state.tr.setNodeAttribute(item, 'checked', !isChecked));
  onChecked(!isChecked);
  return true;
}

/** A plain click only moves the caret. */
export function followLink(event: MouseEvent): boolean {
  const link = event.target instanceof Element ? event.target.closest('a[data-link]') : null;
  if (link === null || !(event.metaKey || event.ctrlKey)) return false;
  event.preventDefault();
  openAddress(link.getAttribute('data-link'));
  return true;
}

/** Shows the lines again after an input method. The editor reads the composed text first. */
export function endComposition(view: EditorView, onComposed: () => void): void {
  setTimeout(() => {
    if (view.isDestroyed) return;
    view.dispatch(view.state.tr.setMeta(linesKey, 'composed'));
    onComposed();
  });
}
