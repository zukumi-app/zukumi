import type { TextFrame } from '@zukumi/engine';
import type { LookMark } from '@zukumi/model/tables';
import { EditorState, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { caretPlugin } from './caret-plugin';
import { docFrom, editorSchema } from './editor-schema';
import { FieldActions } from './field-actions';
import { moveCaret, placeCaret } from './field-caret';
import { inputPlugin } from './field-input';
import { layOver } from './frame-style';
import { linePlugin } from './line-plugin';
import { listRules } from './list-rules';
import { oneLinePlugin } from './one-line-plugin';
import { startingWith, startMarksPlugin } from './start-marks';
import { isFromShared, sharedTextPlugin } from './shared-text-plugin';
import { limitPlugin, stateAfter } from './text-limit';
import type {
  BarWish,
  Caret,
  TextField,
  TextFieldOptions,
  TextFormat,
} from './text-field-contract';
import { replaceMarked, typeCharacter } from './typed-text';

export type { BarWish, Caret, TextField, TextFieldOptions, TextFormat };

/** An editable field over the canvas whose letters stand exactly where the canvas draws them. */
export function openTextField(options: TextFieldOptions): TextField {
  const { parent } = options;
  const actions = new FieldActions(options);
  const editor = openEditor(actions);
  actions.attach(editor);
  const stopFollowing = followFrame(editor, actions);

  return {
    get isComposing() {
      return editor.composing;
    },
    run: (wanted) => {
      actions.command(editor, wanted);
      editor.focus();
    },
    focus: (caret) => {
      editor.focus();
      placeCaret(editor, parent, caret);
    },
    place: (caret) => {
      placeCaret(editor, parent, caret);
    },
    beginWith: (marks) => {
      beginWith(editor, marks);
    },
    refocus: () => {
      editor.focus();
    },
    write: (text, caret) => {
      actions.start();
      replaceMarked(editor, text, caret);
    },
    type: (text) => {
      actions.start();
      typeIn(editor, options.isOneLine ? text.replaceAll('\n', ' ') : text);
    },
    press: (event) => {
      actions.start();
      pressIn(editor, event);
    },
    insert: (text) => {
      actions.start();
      insertIn(editor, text);
    },
    destroy: () => {
      stopFollowing();
      editor.destroy();
    },
  };
}

function openEditor(actions: FieldActions): EditorView {
  const { parent, document, writing, isInFlow, startMarks, isOneLine } = actions.options;
  return new EditorView(parent, {
    state: EditorState.create({
      schema: editorSchema,
      doc: docFrom(document.content),
      plugins: [
        sharedTextPlugin(document.fragment, isOneLine),
        startMarksPlugin(startMarks),
        inputPlugin(actions),
        // Keys that lead elsewhere come first.
        caretPlugin(),
        limitPlugin(),
        isOneLine
          ? oneLinePlugin()
          : listRules(
              () => actions.offers('list'),
              () => {
                document.inputs.stopCapturing();
              },
            ),
        linePlugin(writing, isInFlow),
      ],
    }),
    attributes: actions.attributes(),
    // Plugins already change the text while the view is still being built.
    dispatchTransaction(this: EditorView, transaction) {
      // Whoever only waits goes on behind everything, also behind what others have added since.
      if (actions.isWaiting && isFromShared(transaction)) {
        transaction.setSelection(TextSelection.atEnd(transaction.doc));
      }
      this.updateState(stateAfter(this.state, transaction, actions.options.onFull));
      fit(this.dom, writing.frame, isInFlow);
      actions.tell(this);
    },
  });
}

/** Keeps the field over the text on the canvas until the returned function is called. */
function followFrame(editor: EditorView, actions: FieldActions): () => void {
  const { writing, isInFlow } = actions.options;
  fit(editor.dom, writing.frame, isInFlow);
  return writing.onFrame((frame) => {
    fit(editor.dom, frame, isInFlow);
    actions.tell(editor);
  });
}

function beginWith(editor: EditorView, marks: readonly LookMark[]): void {
  const transaction = startingWith(editor.state, marks);
  if (transaction !== null) editor.dispatch(transaction);
}

/** Among other content the page itself gives the field its place. */
function fit(dom: HTMLElement, frame: TextFrame, isInFlow: boolean): void {
  if (isInFlow) return;
  layOver(dom, frame);
  // The marks refer to these, because the ground can change below them.
  for (const [ink, color] of Object.entries(frame.inks)) {
    dom.style.setProperty(`--ink-${ink}`, color);
  }
  if (frame.color === 'transparent') dom.style.setProperty('--ink-free', frame.color);
  else dom.style.removeProperty('--ink-free');
}

function typeIn(editor: EditorView, text: string): void {
  for (const character of text) typeCharacter(editor, character);
}

function insertIn(editor: EditorView, text: string): void {
  // The characters after it have to arrive here, too.
  editor.focus();
  editor.dispatch(editor.state.tr.insertText(text));
}

function pressIn(editor: EditorView, event: KeyboardEvent): void {
  editor.focus();
  if (editor.someProp('handleKeyDown', (handle) => handle(editor, event)) === true) return;
  moveCaret(editor, event);
}
