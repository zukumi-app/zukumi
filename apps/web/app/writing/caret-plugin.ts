import { Plugin, TextSelection } from 'prosemirror-state';
import { caretEditorOf, selectionIn, type CaretEditor } from './shared-text-plugin';
import { moveCaret } from './field-caret';
import { caretStep, hasMod, type Key } from './writing-keys';

/** How long after the focus the editor takes the very beginning for a slip, in milliseconds. */
const DOUBTED_FOR = 200;

/** Tells about a new selection. */
interface SelectionPage {
  addEventListener: ChangeListening;
  removeEventListener: ChangeListening;
}
type ChangeListening = (
  type: 'selectionchange',
  listener: () => void,
  options: { readonly capture: true },
) => void;

interface CaretFollowing {
  readonly pressed: (view: CaretEditor, event: Key) => void;
  readonly focused: (now: number) => void;
  /** Whether the key has to move the caret without the browser, whose report may come too late. */
  readonly isDoubted: (view: CaretEditor, event: Key, now: number) => boolean;
  readonly follow: (
    view: CaretEditor,
    page: SelectionPage | null,
  ) => { readonly destroy: () => void };
}

/**
 * Whether there is a caret that a key can move. In an empty text the key may be meant for the board,
 * and browsers differ in where they go from marked text.
 */
function standsInText(view: CaretEditor): boolean {
  const [anchor, head] = selectionIn(view);
  return anchor === head && view.state.doc.textContent !== '';
}

/** What the plugin does with the keys and the caret of an editor. */
export function followCaret(): CaretFollowing {
  let isMovedByKey = false;
  let focusedAt = Number.NEGATIVE_INFINITY;

  function takeOver(view: CaretEditor): void {
    if (!isMovedByKey) return;
    isMovedByKey = false;
    const { tr, doc, selection } = view.state;
    const beginning = TextSelection.atStart(doc);
    const [anchor, head] = selectionIn(view);
    if (anchor !== beginning.anchor || head !== beginning.head || selection.eq(beginning)) return;
    view.dispatch(tr.setSelection(beginning).scrollIntoView());
  }

  return {
    pressed: (view, event) => {
      // The page may not have reported the last key yet.
      takeOver(view);
      isMovedByKey = caretStep(event)?.erases === false;
    },
    focused: (now) => {
      // What the browser does with the caret now comes from no key.
      isMovedByKey = false;
      focusedAt = now;
    },
    isDoubted: (view, event, now) => {
      const step = caretStep(event);
      if (step === null || step.erases || step.alter === 'extend') return false;
      if (now - focusedAt > DOUBTED_FOR || !standsInText(view)) return false;
      // Only the browser knows how to get to the ends of the whole text.
      const isAlongLine = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
      return isAlongLine || !hasMod(event);
    },
    follow: (view, page) => {
      const onChange = (): void => {
        takeOver(view);
      };
      // The editor listens on the document, which comes after the window.
      page?.addEventListener('selectionchange', onChange, { capture: true });
      return {
        destroy: () => {
          page?.removeEventListener('selectionchange', onChange, { capture: true });
        },
      };
    },
  };
}

/**
 * Lets a key lead to the very beginning of the text at any time. Right after the focus the editor
 * would take that for a slip of the browser and put the caret back.
 */
export function caretPlugin(): Plugin {
  const { pressed, focused, isDoubted, follow } = followCaret();
  return new Plugin({
    props: {
      handleKeyDown: (view, event) =>
        isDoubted(caretEditorOf(view), event, performance.now()) && moveCaret(view, event),
      handleDOMEvents: {
        keydown(view, event) {
          pressed(caretEditorOf(view), event);
          return false;
        },
        focus() {
          focused(performance.now());
          return false;
        },
      },
    },
    view: (view) => follow(caretEditorOf(view), view.dom.ownerDocument.defaultView),
  });
}
