import { createdObject } from './creation.ts';
import { entryFieldPattern, type Id, type Seq } from './base.ts';
import { isEntry, isObjectKind, kindDefinition, type ObjectKind } from './kinds/index.ts';
import {
  valueOf,
  withSentProps,
  type AnyObjectOf,
  type BoardObject,
  type ObjectOf,
} from './objects.ts';
import type { NoteProps } from './kinds/note.ts';
import type { CreateOperation, EntryOperation, Operation, SentOperation } from './operations.ts';
import { emptyTextField, isBlank, type TextField } from './rich-text.ts';
import { usualProps } from './usual-props.ts';
import { arrangement, textProperty, writtenByConverting } from './writes.ts';

type SentCreation = Extract<SentOperation, { op: 'create' }>;

/** Whether a browser may send the creation: its kind and every property are allowed. */
function isCreation(sent: SentCreation): sent is SentCreation & CreateOperation {
  const { kind, props } = sent;
  if (!isObjectKind(kind) || kind === 'hidden_sheet') return false;
  return kindDefinition(kind).createSchema.safeParse(props).success;
}

/** `null` if the kind or a property is not allowed. */
export function newObject(creation: SentCreation, author: Id | null, seq: Seq): BoardObject | null {
  if (!isCreation(creation)) return null;
  const object = createdObject(creation);
  if (object.kind !== 'note') return { ...object, createdSeq: seq };
  const authorship: Pick<NoteProps, 'author' | 'imported'> =
    creation.origin === 'import' ? { author: null, imported: true } : { author };
  return { ...object, props: { ...object.props, ...authorship }, createdSeq: seq };
}

/** The properties must have been checked before, here or on the server. */
export function withProps(object: BoardObject, props: Record<string, unknown>): BoardObject {
  const removed = Object.keys(props).filter(
    (name) => props[name] === null && valueOf(object, name) !== null && isEntry(name),
  );
  return withoutLostTexts(withSentProps(object, props), removed);
}

/** Texts of removed entries leave the object, so that nobody receives them any more. */
function withoutLostTexts(object: BoardObject, removed: readonly string[]): BoardObject {
  if (removed.length === 0) return object;
  const ids = new Set(removed.map((entry) => entry.slice(entry.indexOf('/') + 1)));
  const isLost = (field: string): boolean =>
    field.split('/').some((part) => ids.has(part)) &&
    entryFieldPattern.test(field) &&
    !acceptsField(object, field);
  const texts = Object.entries(object.texts).filter(([field]) => !isLost(field));
  if (texts.length === Object.keys(object.texts).length) return object;
  return { ...object, texts: Object.fromEntries(texts) };
}

export function acceptsField<K extends ObjectKind>(object: ObjectOf<K>, field: string): boolean {
  return kindDefinition(object.kind).acceptsField(object.props, field);
}

/** The field, or an empty one if it comes into being with the first character. */
export function textOf(object: BoardObject, field: string): TextField | undefined {
  return (
    object.texts[field] ?? (acceptsField(object, field) ? emptyTextField(object.id) : undefined)
  );
}

/** Whether a deletion applies to what the object says now. */
export function mayDelete(
  { texts }: BoardObject,
  { onlyIfBlank }: Extract<Operation, { op: 'delete' }>,
): boolean {
  return onlyIfBlank !== true || Object.values(texts).every(({ content }) => isBlank(content));
}

export function withText(object: BoardObject, field: string, text: TextField): BoardObject {
  return { ...object, texts: { ...object.texts, [field]: text } };
}

type Conversion = Omit<Extract<EntryOperation, { op: 'convert' }>, 'op' | 'object' | 'previous'>;

/** Keeps the link between a kind and its properties. */
function asKind<K extends ObjectKind>(kind: K, rest: Omit<ObjectOf<K>, 'kind'>): AnyObjectOf<K> {
  return { ...rest, kind };
}

/** The object as another kind. Its texts stay, those the new kind needs in addition are empty. */
export function withConversion(
  object: BoardObject,
  { kind, props, retained }: Conversion,
): BoardObject {
  const { textFields } = kindDefinition(kind);
  const missing = textFields.filter((field) => !Object.hasOwn(object.texts, field));
  const texts = Object.fromEntries(missing.map((field) => [field, emptyTextField(object.id)]));
  const { x, y, order } = object.props;
  const usual = asKind(kind, {
    ...object,
    props: usualProps(kind, { x, y, order }),
    texts: { ...object.texts, ...texts },
    retained,
  });
  return withSentProps(usual, props);
}

/** Notes the number of a change. The number of the creation covers changes of the same entry. */
export function withChangedSeq(
  object: BoardObject,
  properties: readonly string[],
  seq: Seq,
): BoardObject {
  if (seq === object.createdSeq) return object;
  const changed = Object.fromEntries(properties.map((property) => [property, seq]));
  return { ...object, changedSeqs: { ...object.changedSeqs, ...changed } };
}

export function withChangedText(
  object: BoardObject,
  field: string,
  text: TextField,
  seq: Seq,
): BoardObject {
  return withChangedSeq(withText(object, field, text), [textProperty(field)], seq);
}

export function withChangedKind(
  object: BoardObject,
  conversion: Conversion,
  seq: Seq,
): BoardObject {
  const written = writtenByConverting(conversion.kind);
  return withChangedSeq(withConversion(object, conversion), written, seq);
}

export function withArrangedLayer(object: BoardObject, order: string, seq: Seq): BoardObject {
  return withChangedSeq(withProps(object, { order }), [arrangement], seq);
}

export function withChangedProps(
  object: BoardObject,
  props: Record<string, unknown>,
  seq: Seq,
): BoardObject {
  return withChangedSeq(withProps(object, props), Object.keys(props), seq);
}
