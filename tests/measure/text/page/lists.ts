import type { RichText } from '../../../../packages/model/src/index.ts';
import { EditorState, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import {
  contentOf,
  docFrom,
  plainContent,
} from '../../../../apps/web/app/writing/editor-schema.ts';
import { signBack } from '../../../../apps/web/app/writing/field-keys.ts';
import { listRules } from '../../../../apps/web/app/writing/list-rules.ts';

/** An editor with nothing but the rules for lists. */
export interface ListBench {
  /** Shows the text with the caret at the end of the first line. */
  readonly open: (text: string) => void;
  readonly content: () => RichText;
  readonly bringSignBack: () => void;
}

export function createListBench(host: HTMLElement): ListBench {
  let editor: EditorView | null = null;
  const current = (): EditorView => {
    if (editor === null) throw new Error('No text is open yet.');
    return editor;
  };
  return {
    open: (text) => {
      editor?.destroy();
      const doc = docFrom(plainContent(text));
      const caret = 1 + (text.split('\n')[0]?.length ?? 0);
      const selection = TextSelection.create(doc, caret);
      const plugins = [
        listRules(
          () => true,
          () => undefined,
        ),
      ];
      editor = new EditorView(host, {
        state: EditorState.create({ doc, plugins, selection }),
        attributes: { class: 'field' },
      });
      editor.focus();
    },
    content: () => contentOf(current().state.doc),
    bringSignBack: () => {
      const view = current();
      const transaction = signBack(view.state);
      if (transaction !== null) view.dispatch(transaction);
    },
  };
}
