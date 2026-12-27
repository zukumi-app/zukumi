import type { TextFrame, WritingSession } from '@zukumi/engine';
import { limits, type Point, type Rect } from '@zukumi/model';
import { undoInputRule } from 'prosemirror-inputrules';
import { Slice, type Node } from 'prosemirror-model';
import { EditorState, Plugin, TextSelection, type Transaction } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { openAddress } from './address';
import { caretPlugin } from './caret-plugin';
import { docFrom, editorSchema, listOf, plainContent } from './editor-schema';
import { linePlugin, linesKey } from './line-plugin';
import { listRules } from './list-rules';
import { contentOfHtml } from './pasted-html';
import { clipboardSerializer, pasted } from './pasting';
import { isFromShared, sharedTextPlugin } from './shared-text-plugin';
import {
  commanded,
  deleteMarked,
  deleteNext,
  isInList,
  leaveList,
  lookOf,
  splitLine,
  type TextCommand,
  type TextLook,
} from './text-commands';
import type { WritingDocument } from './writing-document';
import {
  caretStep,
  marksAll,
  edgeKey,
  isUndo,
  joinLines,
  lookInput,
  lookKey,
  startsWriting,
  writingKey,
  type WritingKey,
} from './writing-keys';

export interface TextFieldOptions {
  /** Element that lies exactly over the canvas. */
  readonly parent: HTMLElement;
  readonly document: WritingDocument;
  readonly writing: WritingSession;
  /** Says to screen readers what is being written. */
  readonly label: string;
  /**
   * Waits for the first character without showing that it does. Everything else the person presses
   * goes on to the board.
   */
  readonly isWaiting: boolean;
  /** Stands among other content of the page instead of over the canvas. */
  readonly isInFlow: boolean;
  /** The first character has arrived. */
  onStart(): void;
  /** Returns whether the key has done something. Otherwise the browser handles it. */
  onKey(key: WritingKey): boolean;
  /** Something else is marked, it looks different, or it is at another place on the screen. */
  onFormat(format: TextFormat): void;
  /** Items of a check list are done or open now. */
  onChecked(isDone: boolean): void;
  /** The person wants to go on in the bar. */
  onAsk(wish: BarWish): void;
  /** An input method has finished, so that changes from outside may be shown again. */
  onComposed(): void;
}

export interface TextFormat {
  readonly look: TextLook;
  /** Around the marked text, in pixels of the field's parent. `null` if nothing is marked. */
  readonly marked: Rect | null;
}

/** A link still needs its address, everything else begins with the first tool. */
export type BarWish = 'link' | 'tools';

export type Caret = 'start' | 'end' | Point;

export interface TextField {
  readonly isComposing: boolean;
  focus(caret: Caret): void;
  /** Puts the caret there and leaves the focus where it is. */
  place(caret: Caret): void;
  /** Takes the focus back with the caret where it was. */
  refocus(): void;
  /** Puts text in the place of the selection, in one step for undo. The caret counts from its start. */
  write(text: string, caret?: { readonly anchor: number; readonly head: number }): void;
  /** Types text that did not arrive in the field, character by character. */
  type(text: string): void;
  /** Does what a key does that did not arrive in the field. */
  press(event: KeyboardEvent): void;
  /** Writes at the caret what did not arrive as a key of the field. */
  insert(text: string): void;
  run(command: TextCommand): void;
  destroy(): void;
}

/** An editable field over the canvas whose letters stand exactly where the canvas draws them. */
export function openTextField(options: TextFieldOptions): TextField {
  const { parent, document, writing, isInFlow } = options;
  let isWaiting = options.isWaiting;
  // Plugins already work while the view is still being built.
  const built: { view?: EditorView } = {};

  const input = new Plugin({
    filterTransaction: (transaction, state) =>
      !transaction.docChanged ||
      // What others have written is part of the text, however long it is.
      isFromShared(transaction) ||
      lengthOf(transaction.doc) <= limits.textCharactersWhileWriting ||
      lengthOf(transaction.doc) <= lengthOf(state.doc),
    props: {
      handleKeyDown(current, event) {
        if (event.isComposing) return false;
        if (event.key === 'F6' && !event.shiftKey) {
          options.onAsk('tools');
          return true;
        }
        const key = writingKey(event) ?? edgeKey(event, current);
        if (isInList(current.state) && (key === 'next_right' || key === 'previous')) {
          command(current, { type: key === 'previous' ? 'outdent' : 'indent' });
          return true;
        }
        if (key !== null) return options.onKey(key);
        if (isUndo(event)) {
          if (event.shiftKey) document.inputs.redo();
          else document.inputs.undo();
          return true;
        }
        const wanted = lookKey(event);
        if (wanted !== null) {
          if (wanted === 'link') options.onAsk('link');
          else command(current, wanted);
          return true;
        }
        if (event.key === 'Backspace' || event.key === 'Delete') {
          const isWord = event.altKey || event.ctrlKey || event.metaKey;
          const isDone = edit(current, deleted(current.state, event.key, isWord));
          return isDone || repeats(current, event);
        }
        if (repeats(current, event)) return true;
        if (event.key !== 'Enter') {
          // The browser then only has to insert the character.
          if (event.key === ' ' || startsWriting(event)) edit(current, deleteMarked(current.state));
          return false;
        }
        // In a list it always begins the next item.
        const isInItem = isInList(current.state);
        if (!event.shiftKey && !isInItem && options.onKey('enter')) return true;
        return edit(current, splitLine(current.state));
      },
      handlePaste(current, event) {
        start();
        document.inputs.stopCapturing();
        const plain = event.clipboardData?.getData('text/plain') ?? '';
        const html = event.clipboardData?.getData('text/html') ?? '';
        // Parsing alone neither loads nor runs anything.
        const parsed = html === '' ? null : new DOMParser().parseFromString(html, 'text/html');
        const formatted = parsed === null ? null : contentOfHtml(parsed.body);
        edit(current, pasted(current.state, { plain, formatted }));
        // Never lets the browser insert foreign markup.
        return true;
      },
      handleDrop: () => true,
      clipboardSerializer,
      clipboardTextSerializer: ({ content }) => content.textBetween(0, content.size, '\n'),
      handleDOMEvents: {
        keydown: (_current, event) => {
          if (!isWaiting) return false;
          const isOpening = event.key === 'Enter' || event.key === 'F2';
          if (isOpening) event.preventDefault();
          if (isOpening || startsWriting(event)) {
            start();
            return isOpening;
          }
          // Everything else is a command for the board.
          return true;
        },
        // Emoji, dictation and spelling corrections arrive without a key.
        beforeinput: (current, event) => {
          const wanted = lookInput(event.inputType);
          if (!isWaiting && wanted !== null) command(current, wanted);
          if (!isWaiting && event.inputType.startsWith('format')) event.preventDefault();
          if (!isWaiting) return wanted !== null;
          if (event.inputType.startsWith('insert')) {
            start();
            return false;
          }
          event.preventDefault();
          return true;
        },
        mousedown: (current, event) => {
          const item = boxAt(current, event);
          if (item === null) return false;
          event.preventDefault();
          document.inputs.stopCapturing();
          const isChecked = current.state.doc.nodeAt(item)?.attrs.checked === true;
          current.dispatch(current.state.tr.setNodeAttribute(item, 'checked', !isChecked));
          options.onChecked(!isChecked);
          return true;
        },
        // A plain click only moves the caret.
        click: (_current, event) => {
          const link =
            event.target instanceof Element ? event.target.closest('a[data-link]') : null;
          if (link === null || !(event.metaKey || event.ctrlKey)) return false;
          event.preventDefault();
          openAddress(link.getAttribute('data-link'));
          return true;
        },
        compositionstart: () => {
          start();
          return false;
        },
        compositionend(current) {
          // The editor reads the composed text first.
          setTimeout(() => {
            if (current.isDestroyed) return;
            current.dispatch(current.state.tr.setMeta(linesKey, 'composed'));
            options.onComposed();
          });
          return false;
        },
      },
    },
  });

  function edit(current: EditorView, transaction: Transaction | null): boolean {
    if (transaction !== null) current.dispatch(transaction);
    return transaction !== null;
  }

  function tell(current: EditorView): void {
    options.onFormat({ look: lookOf(current.state), marked: markedIn(current, parent) });
  }

  /** A step of its own for undo. */
  function command(current: EditorView, wanted: TextCommand): void {
    document.inputs.stopCapturing();
    const hasChanged = edit(current, commanded(current.state, wanted));
    document.inputs.stopCapturing();
    if (!hasChanged || wanted.type !== 'tick') return;
    options.onChecked(current.state.selection.$from.parent.attrs.checked === true);
  }

  function start(): void {
    if (!isWaiting) return;
    isWaiting = false;
    built.view?.setProps({ attributes: attributes() });
    options.onStart();
    if (built.view !== undefined) tell(built.view);
  }

  function attributes(): Record<string, string> {
    return {
      class: isInFlow ? 'page-field' : `writing-field${isWaiting ? ' waiting' : ''}`,
      role: 'textbox',
      'aria-multiline': 'true',
      'aria-label': options.label,
      spellcheck: 'true',
      lang: writing.frame.language,
      ...(isWaiting && { 'data-waiting': '' }),
    };
  }

  const fit = (dom: HTMLElement, frame: TextFrame): void => {
    if (isInFlow) return;
    const { style } = dom;
    style.transform = `matrix(${frame.matrix.join(',')})`;
    style.width = `${String(frame.width)}px`;
    style.height = `${String(frame.height)}px`;
    style.paddingTop = `${String(frame.offsetTop)}px`;
    style.fontSize = `${String(frame.fontSize)}px`;
    style.lineHeight = `${String(frame.lineHeight)}px`;
    style.color = frame.color;
    // The marks refer to these, because the ground can change below them.
    for (const [ink, color] of Object.entries(frame.inks)) {
      style.setProperty(`--ink-${ink}`, color);
    }
  };

  const editor = new EditorView(parent, {
    state: EditorState.create({
      schema: editorSchema,
      doc: docFrom(document.content),
      plugins: [
        sharedTextPlugin(document.fragment),
        caretPlugin(),
        input,
        listRules(() => {
          document.inputs.stopCapturing();
        }),
        linePlugin(writing, isInFlow),
      ],
    }),
    attributes: attributes(),
    dispatchTransaction(this: EditorView, transaction) {
      // Whoever only waits goes on behind everything, also behind what others have added since.
      if (isWaiting && isFromShared(transaction)) {
        transaction.setSelection(TextSelection.atEnd(transaction.doc));
      }
      this.updateState(this.state.apply(transaction));
      fit(this.dom, writing.frame);
      tell(this);
    },
  });
  built.view = editor;
  fit(editor.dom, writing.frame);
  const stopFollowing = writing.onFrame((frame) => {
    fit(editor.dom, frame);
    tell(editor);
  });

  /** Goes the way of a key, so that signs for lists work. */
  function type(character: string): void {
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

  function place(caret: Caret): void {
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

  return {
    get isComposing() {
      return editor.composing;
    },
    run(wanted) {
      command(editor, wanted);
      editor.focus();
    },
    focus(caret) {
      editor.focus();
      place(caret);
    },
    place,
    refocus() {
      editor.focus();
    },
    write(text, caret) {
      start();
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
    },
    type(text) {
      start();
      for (const character of text) type(character);
    },
    press(event) {
      start();
      editor.focus();
      if (editor.someProp('handleKeyDown', (handle) => handle(editor, event)) === true) return;
      moveCaret(editor, event);
    },
    insert(text) {
      start();
      // The characters after it have to arrive here, too.
      editor.focus();
      editor.dispatch(editor.state.tr.insertText(text));
    },
    destroy() {
      stopFollowing();
      editor.destroy();
    },
  };
}

/** The browser itself does nothing with a key that a script repeats. */
function repeats(editor: EditorView, event: KeyboardEvent): boolean {
  return !event.isTrusted && moveCaret(editor, event);
}

/** Does what the browser does with a key for the caret. Says whether it was one. */
function moveCaret(editor: EditorView, event: KeyboardEvent): boolean {
  const { selection, tr, doc } = editor.state;
  if (marksAll(event)) {
    const whole = TextSelection.between(doc.resolve(0), doc.resolve(doc.content.size));
    editor.dispatch(tr.setSelection(whole));
    return true;
  }
  const step = caretStep(event);
  if (step === null) return false;
  if (step.erases && !selection.empty) {
    editor.dispatch(tr.deleteSelection());
    return true;
  }
  // Only the browser knows where words and lines end.
  const shown = globalThis.getSelection();
  shown?.modify(step.erases ? 'extend' : step.alter, step.direction, step.granularity);
  if (!shown?.anchorNode || !shown.focusNode) return true;
  const anchor = editor.posAtDOM(shown.anchorNode, shown.anchorOffset);
  const head = editor.posAtDOM(shown.focusNode, shown.focusOffset);
  tr.setSelection(TextSelection.between(doc.resolve(anchor), doc.resolve(head)));
  editor.dispatch(step.erases ? tr.deleteSelection() : tr);
  return true;
}

/** The item of a check list whose box lies under the pointer: everything ahead of its words. */
function boxAt(editor: EditorView, { target, clientX }: MouseEvent): number | null {
  const line = target instanceof Element ? target.closest('[role=textbox] > p') : null;
  if (line === null) return null;
  const start = editor.posAtDOM(line, 0);
  const node = editor.state.doc.nodeAt(start - 1);
  if (node === null || listOf(node)?.list !== 'check') return null;
  const { left, right } = editor.coordsAtPos(start, 1);
  const isAhead = line.getAttribute('dir') === 'rtl' ? clientX > right : clientX < left;
  return isAhead ? start - 1 : null;
}

/** Where the marked text stands on the screen. Several lines take the width of the field. */
function markedIn(editor: EditorView, parent: HTMLElement): Rect | null {
  const { from, to, empty } = editor.state.selection;
  if (empty) return null;
  const [start, end] = [editor.coordsAtPos(from, 1), editor.coordsAtPos(to, -1)];
  const field = editor.dom.getBoundingClientRect();
  const isOneLine = start.top === end.top;
  const { left, right } = isOneLine ? { left: start.left, right: end.right } : field;
  const origin = parent.getBoundingClientRect();
  return {
    x: Math.min(left, right) - origin.left,
    y: start.top - origin.top,
    width: Math.abs(right - left),
    height: end.bottom - start.top,
  };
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
  let withSign: Transaction | null = null;
  undoInputRule(state, (transaction) => {
    withSign = transaction;
  });
  return withSign ?? leaveList(state) ?? joinLines(state, -1);
}

/** Line breaks count, as they do on the server. */
function lengthOf(doc: Node): number {
  return doc.textBetween(0, doc.content.size, '\n').length;
}
