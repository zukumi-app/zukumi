import { inOneLine, plainText } from '@zukumi/model';
import { Plugin, type EditorState, type Transaction } from 'prosemirror-state';
import { listOf, plainContent } from './editor-schema';
import { isComposed } from './line-plugin';
import type { Pasted } from './pasting';
import { isFromShared } from './shared-text-plugin';
import { setList } from './text-commands';

/** Keeps a title in one line. An older one becomes a line with the next change. */
export function oneLinePlugin(): Plugin {
  return new Plugin({
    appendTransaction: (transactions, _before, state) =>
      transactions.some(isFinishedChange) ? joined(state) : null,
  });
}

/** What others change does not count. Joining text under an input method would end its composition. */
function isFinishedChange(change: Transaction): boolean {
  if (isComposed(change)) return true;
  return change.docChanged && !isFromShared(change) && change.getMeta('composition') === undefined;
}

/** What is pasted into a title, without line breaks and lists. */
export function pastedInTitle({ plain, formatted }: Pasted): Pasted {
  return {
    plain: plainText(inOneLine(plainContent(plain))),
    formatted: formatted === null ? null : inOneLine(formatted),
  };
}

/** Every word in one line, `null` if it is one already. */
function joined({ doc, tr }: EditorState): Transaction | null {
  const isList = doc.firstChild !== null && listOf(doc.firstChild) !== null;
  if (doc.childCount <= 1 && !isList) return null;
  const first = doc.children.findIndex(({ content }) => content.size > 0);
  let at = doc.content.size;
  for (const [index, line] of [...doc.children.entries()].slice(1).reverse()) {
    at -= line.nodeSize;
    tr.join(at);
    if (line.content.size > 0 && first < index) tr.insertText(' ', at - 1);
  }
  setList(tr, 0, null);
  return tr;
}
