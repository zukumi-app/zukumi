import type { EditorPage } from '../shared-text-plugin';

/** What the page around an editor tells about it. */
interface Page {
  hasFocus: () => boolean;
  /** Where the page shows the caret, `null` if that is outside of the editor. */
  shown: () => { readonly anchor: number; readonly head: number } | null;
  /** Whoever hears about a new selection. */
  listeners?: Map<unknown, () => void>;
}

type ChangeListening = (type: 'selectionchange', listener: () => void) => void;

interface PageElement extends EditorPage<object> {
  readonly ownerDocument: EditorPage<object>['ownerDocument'] & {
    readonly defaultView: {
      addEventListener: ChangeListening;
      removeEventListener: ChangeListening;
    };
  };
}

/** The element of an editor on a page that knows nothing but the focus and the selection. */
export function elementOn({ hasFocus, shown, listeners = new Map() }: Page): PageElement {
  const node = {};
  const element: PageElement = {
    contains: (other) => other === node,
    ownerDocument: {
      get activeElement() {
        return hasFocus() ? element : null;
      },
      defaultView: {
        addEventListener: (_type, listener) => {
          listeners.set(listener, listener);
        },
        removeEventListener: (_type, listener) => {
          listeners.delete(listener);
        },
      },
      getSelection: () => {
        const place = shown();
        const found = place === null ? null : node;
        return {
          ...{ anchorNode: found, anchorOffset: place?.anchor ?? 0 },
          ...{ focusNode: found, focusOffset: place?.head ?? 0 },
        };
      },
    },
  };
  return element;
}
