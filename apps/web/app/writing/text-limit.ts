import { limits } from '@zukumi/model';
import { Plugin, type EditorState, type Transaction } from 'prosemirror-state';
import { isFromShared } from './shared-text-plugin';
import { lengthOf } from './text-commands';

/** Keeps out whatever has no room in the text. */
export function limitPlugin(): Plugin {
  return new Plugin({
    filterTransaction: (transaction) =>
      !transaction.docChanged ||
      // What others have written is part of the text, however long it is.
      isFromShared(transaction) ||
      lengthOf(transaction.doc) <= limits.textCharactersWhileWriting ||
      lengthOf(transaction.doc) <= lengthOf(transaction.before),
  });
}

/** Tells if there was no room for the change, because then nothing of it is in the text. */
export function stateAfter(
  before: EditorState,
  transaction: Transaction,
  onFull: () => void,
): EditorState {
  const { state, transactions } = before.applyTransaction(transaction);
  if (transactions.length === 0) onFull();
  return state;
}
