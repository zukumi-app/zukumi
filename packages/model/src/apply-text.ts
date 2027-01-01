import type { OperationOf } from './apply-context.ts';
import { existing } from './apply-entry.ts';
import { entryFieldPattern, type Id } from './base.ts';
import { save, type ChangingText, type Draft, type Refusal } from './draft.ts';
import { textOf, withChangedSeq, withText } from './object-changes.ts';
import type { BoardObject } from './objects.ts';
import type { TextField } from './rich-text.ts';
import { lastChangeOf, lastTextChange, noteTextBefore, textProperty, writeKey } from './writes.ts';

export function changeText(
  draft: Draft,
  { object: id, field, generation, update }: OperationOf<'text'>,
): Refusal | null {
  const object = draft.objects.get(id);
  if (object === undefined) {
    draft.overruled.push({ object: id, field, cause: 'deleted' });
    return null;
  }
  const current = textOf(object, field);
  if (current === undefined) {
    // Someone else may have removed the entry or converted the object.
    if (object.retained === undefined && !entryFieldPattern.test(field)) {
      return { reason: 'invalid', object: id, field };
    }
    draft.overruled.push({ object: id, field, cause: 'deleted' });
    return null;
  }
  if (current.generation !== generation) {
    draft.overruled.push({ object: id, field, cause: 'text_replaced' });
    return null;
  }
  const property = textProperty(field);
  const reason = changingText(draft, object, field, current).text.add(update);
  if (reason !== null) return { reason, object: id, field };
  draft.objects.set(id, withChangedSeq(object, [property], draft.seq));
  return null;
}

/** Opens a text once per transaction, however many updates it gets. */
function changingText(
  draft: Draft,
  object: BoardObject,
  field: string,
  current: TextField,
): ChangingText {
  const key = writeKey(object.id, textProperty(field));
  const known = draft.texts.get(key);
  if (known !== undefined) return known;
  const operation: ChangingText['operation'] = {
    op: 'text',
    object: object.id,
    field,
    generation: current.generation,
    update: '',
    content: current.content,
    previous: lastChangeOf(object),
  };
  noteTextBefore(
    { get: draft.own.get, set: draft.added.set.bind(draft.added) },
    object.id,
    textProperty(field),
    lastTextChange(object, field),
  );
  save(draft, operation);
  const changing = { text: draft.merger.open(current), operation };
  draft.texts.set(key, changing);
  return changing;
}

/** Texts of one object that are being changed. */
export function textsOf(draft: Draft, id: Id): ChangingText[] {
  return [...draft.texts.values()].filter(({ operation }) => operation.object === id);
}

export function finishTexts(draft: Draft, texts: readonly ChangingText[]): Refusal | null {
  for (const { text, operation } of texts) {
    const { object: id, field } = operation;
    const merged = text.finish();
    if (!merged.ok) return { reason: merged.reason, object: id, field };
    draft.objects.set(id, withText(existing(draft.objects, id), field, merged.field));
    operation.update = merged.update;
    operation.content = merged.field.content;
    draft.texts.delete(writeKey(id, textProperty(field)));
  }
  return null;
}
