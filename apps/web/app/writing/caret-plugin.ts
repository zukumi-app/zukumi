import { Plugin, TextSelection } from 'prosemirror-state';
import { caretEditorOf, selectionIn, type CaretEditor } from './shared-text-plugin';
import { caretStep } from './writing-keys';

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
  readonly pressed: (view: CaretEditor, event: Parameters<typeof caretStep>[0]) => void;
  readonly focused: () => void;
  readonly follow: (
    view: CaretEditor,
    page: SelectionPage | null,
  ) => { readonly destroy: () => void };
}

/** What the plugin does with the keys and the caret of an editor. */
export function followCaret(): CaretFollowing {
  let isMovedByKey = false;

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
    focused: () => {
      // What the browser does with the caret now comes from no key.
      isMovedByKey = false;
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
  const { pressed, focused, follow } = followCaret();
  return new Plugin({
    props: {
      handleDOMEvents: {
        keydown(view, event) {
          pressed(caretEditorOf(view), event);
          return false;
        },
        focus() {
          focused();
          return false;
        },
      },
    },
    view: (view) => follow(caretEditorOf(view), view.dom.ownerDocument.defaultView),
  });
}
