import { Plugin, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { selectionIn } from './shared-text-plugin';
import { caretStep } from './writing-keys';

/**
 * Lets a key lead to the very beginning of the text at any time. Right after the focus the editor
 * would take that for a slip of the browser and put the caret back.
 */
export function caretPlugin(): Plugin {
  let isMovedByKey = false;

  function takeOver(view: EditorView): void {
    if (!isMovedByKey) return;
    isMovedByKey = false;
    const { tr, doc, selection } = view.state;
    const beginning = TextSelection.atStart(doc);
    const [anchor, head] = selectionIn(view);
    if (anchor !== beginning.anchor || head !== beginning.head || selection.eq(beginning)) return;
    view.dispatch(tr.setSelection(beginning).scrollIntoView());
  }

  return new Plugin({
    props: {
      handleDOMEvents: {
        keydown(view, event) {
          // The page may not have reported the last key yet.
          takeOver(view);
          isMovedByKey = caretStep(event)?.erases === false;
          return false;
        },
        focus() {
          // What the browser does with the caret now comes from no key.
          isMovedByKey = false;
          return false;
        },
      },
    },
    view(view) {
      const page = view.dom.ownerDocument.defaultView;
      const onChange = (): void => {
        takeOver(view);
      };
      // The editor listens on the document, which comes after the window.
      page?.addEventListener('selectionchange', onChange, { capture: true });
      return {
        destroy() {
          page?.removeEventListener('selectionchange', onChange, { capture: true });
        },
      };
    },
  });
}
