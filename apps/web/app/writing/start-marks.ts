import type { LookMark } from '@zukumi/model/tables';
import { Mark } from 'prosemirror-model';
import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state';
import { editorMark } from './editor-schema';

const startMarks = new PluginKey<readonly Mark[]>('start marks');

/** Lets the first character of an empty text begin with a look, until the person chooses another. */
export function startMarksPlugin(marks: readonly LookMark[]): Plugin<readonly Mark[]> {
  return new Plugin<readonly Mark[]>({
    key: startMarks,
    state: {
      init: () => marks.map(editorMark),
      apply: (transaction, before) => newMarksIn(transaction) ?? before,
    },
    appendTransaction: (_transactions, before, state) => {
      if (state.doc.textContent !== '') return null;
      const [former, wanted] = [before, state].map((each) => startMarks.getState(each) ?? []);
      if (former === undefined || wanted === undefined) return null;
      const isChosen = state.storedMarks !== null && !Mark.sameSet(state.storedMarks, former);
      const isShown = Mark.sameSet(state.storedMarks ?? [], wanted);
      return isChosen || isShown ? null : state.tr.setStoredMarks(wanted);
    },
  });
}

/** `null` if an empty text begins like this already. */
export function startingWith(state: EditorState, marks: readonly LookMark[]): Transaction | null {
  const wanted = marks.map(editorMark);
  if (Mark.sameSet(startMarks.getState(state) ?? [], wanted)) return null;
  return state.tr.setMeta(startMarks, wanted);
}

function newMarksIn(transaction: Transaction): readonly Mark[] | undefined {
  const marks: unknown = transaction.getMeta(startMarks);
  return Array.isArray(marks) ? marks.filter((mark) => mark instanceof Mark) : undefined;
}
