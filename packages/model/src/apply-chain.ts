import type { Seq } from './base.ts';
import { noteOwnWrites } from './draft.ts';
import type { Entry } from './operations.ts';
import { noteTextBefore, textProperty } from './writes.ts';

/**
 * Raises the own writes of a message by those of a saved transaction. The server calls it for a
 * repeated transaction, so that later ones of the message are not overruled by their own predecessor.
 */
export function extendChain(chain: Map<string, Seq>, entry: Entry): void {
  for (const operation of entry.operations) {
    if (operation.op === 'text') {
      const { object, field, previous } = operation;
      noteTextBefore(chain, object, textProperty(field), previous);
    }
    noteOwnWrites(chain, operation, entry.seq);
  }
}
