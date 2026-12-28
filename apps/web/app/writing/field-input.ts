import { limits } from '@zukumi/model';
import type { Node } from 'prosemirror-model';
import { Plugin } from 'prosemirror-state';
import type { FieldActions } from './field-actions';
import { endComposition, followLink, paste, pressBox, takeInput } from './field-events';
import { pressKey, pressWaitingKey } from './field-keys';
import { clipboardSerializer } from './pasting';
import { isFromShared } from './shared-text-plugin';

/** Leads everything that arrives in the field to its action. */
export function inputPlugin(actions: FieldActions): Plugin {
  return new Plugin({
    filterTransaction: (transaction, state) =>
      !transaction.docChanged ||
      // What others have written is part of the text, however long it is.
      isFromShared(transaction) ||
      lengthOf(transaction.doc) <= limits.textCharactersWhileWriting ||
      lengthOf(transaction.doc) <= lengthOf(state.doc),
    props: {
      handleKeyDown: (view, event) => pressKey(view, event, actions),
      handlePaste: (view, event) => paste(view, event, actions),
      handleDrop: () => true,
      clipboardSerializer,
      clipboardTextSerializer: ({ content }) => content.textBetween(0, content.size, '\n'),
      handleDOMEvents: {
        keydown: (...[, event]) => pressWaitingKey(event, actions),
        beforeinput: (view, event) => takeInput(view, event, actions),
        mousedown: (view, event) => pressBox(view, event, actions),
        click: (...[, event]) => followLink(event),
        compositionstart: () => {
          actions.start();
          return false;
        },
        compositionend: (view) => {
          endComposition(view, actions.options.onComposed);
          return false;
        },
      },
    },
  });
}

/** Line breaks count, as they do on the server. */
function lengthOf(doc: Node): number {
  return doc.textBetween(0, doc.content.size, '\n').length;
}
