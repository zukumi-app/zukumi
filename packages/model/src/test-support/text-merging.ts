import * as Y from 'yjs';
import type { OpenText } from '../apply.ts';
import { emptyTextField, type TextField } from '../rich-text.ts';
import { openTextDoc, textFragment, yjsTextMerger } from '../text/index.ts';
import { testId } from './factories.ts';
import { addParagraph, insertText } from './typing.ts';

/** Update of someone who has opened the field and makes one change. */
export function updateOf(
  field: TextField,
  change: (fragment: Y.XmlFragment, doc: Y.Doc) => void,
): string {
  const doc = openTextDoc(field);
  const updates: Uint8Array[] = [];
  doc.on('update', (update: Uint8Array) => {
    updates.push(update);
  });
  doc.transact(() => {
    change(textFragment(doc), doc);
  });
  return Y.mergeUpdates(updates).toBase64();
}

export function merge(field: TextField, update: string): ReturnType<OpenText['finish']> {
  const text = yjsTextMerger.begin().open(field);
  const reason = text.add(update);
  return reason === null ? text.finish() : { ok: false, reason };
}

export function merged(field: TextField, update: string): TextField {
  const result = merge(field, update);
  if (!result.ok) throw new Error(`The update was refused: ${result.reason}`);
  return result.field;
}

/** As texts were stored before, with an element of its own for every paragraph. */
export function inParagraphs(...paragraphs: string[]): string {
  return updateOf(emptyTextField(testId(1)), (fragment) => {
    for (const [index, text] of paragraphs.entries()) {
      if (index > 0) addParagraph(fragment);
      if (text !== '') insertText(fragment, text, { paragraph: index });
    }
  });
}
