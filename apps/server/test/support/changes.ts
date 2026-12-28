import { randomUUID } from 'node:crypto';
import {
  emptyTextField,
  kinds,
  orderBetween,
  type BoardObject,
  type Id,
  type NoteProps,
  type Operation,
  type RichText,
  type TextField,
  type Transaction,
  without,
} from '@zukumi/model';
import { textFragment, textUpdateFrom } from '@zukumi/model/text';
import * as Y from 'yjs';

export function transaction(...operations: Operation[]): Transaction {
  return { id: randomUUID(), operations };
}

export function newNote(object: Id, props: Partial<Omit<NoteProps, 'author'>> = {}): Operation {
  const defaults = without(kinds.note.defaults(), 'author');
  const place = { x: 0, y: 0, order: orderBetween(null, null) };
  return { op: 'create', object, kind: 'note', props: { ...defaults, ...place, ...props } };
}

/** Replaces the text of an object. Without a field, the object is a new one. */
export function newText(
  object: Id,
  text: string,
  field: TextField = emptyTextField(object),
): Operation {
  const update = textUpdateFrom(richText(text), field);
  return { op: 'text', object, field: 'text', generation: field.generation, update };
}

/** Text operation with an update an editor has produced. */
export function textChange(object: Id, bytes: Uint8Array): Transaction {
  const update = Buffer.from(bytes).toString('base64');
  return transaction({ op: 'text', object, field: 'text', generation: object, update });
}

/** Types single characters at places all over the text, which costs Yjs the most per byte. */
export function typeScattered(doc: Y.Doc, characters: number): Uint8Array {
  const updates: Uint8Array[] = [];
  const collect = (update: Uint8Array): void => {
    updates.push(update);
  };
  doc.on('update', collect);
  const text = editableText(doc);
  for (let count = 0; count < characters; count += 1) {
    text.insert((count * 7_919) % (text.length + 1), 'x');
  }
  doc.off('update', collect);
  return Y.mergeUpdates(updates);
}

function editableText(doc: Y.Doc): Y.XmlText {
  const paragraph = textFragment(doc).get(0);
  if (!(paragraph instanceof Y.XmlElement)) throw new Error('A text has at least one paragraph');
  const known = paragraph.get(0);
  if (known instanceof Y.XmlText) return known;
  const text = new Y.XmlText();
  paragraph.insert(0, [text]);
  return text;
}

export function richText(text: string): RichText {
  return {
    type: 'doc',
    content: [{ type: 'paragraph', ...(text !== '' && { content: [{ type: 'text', text }] }) }],
  };
}

export function textOf(object: BoardObject | undefined): TextField {
  const field = object?.texts['text'];
  if (field === undefined) throw new Error('The object has no text');
  return field;
}
