import { entryFieldPattern, type Id, type Seq } from './base.ts';
import {
  isObjectKind,
  isTextField,
  isWritableProperty,
  kindDefinition,
  type ObjectKind,
} from './kinds/index.ts';
import { type BoardObject, type ObjectOf } from './objects.ts';
import { type CreateOperation, type EntryOperation, type Operation } from './operations.ts';
import { emptyTextField, isBlank, type TextField } from './rich-text.ts';
import { arrangement, textProperty, writtenByConverting } from './writes.ts';

/** `null` if the kind or a property is not allowed. */
export function newObject(
  { object: id, kind, props, origin }: CreateOperation,
  author: Id | null,
  seq: Seq,
): BoardObject | null {
  if (!isObjectKind(kind)) return null;
  const definition = kindDefinition(kind);
  const checked = definition.createSchema.safeParse(props);
  if (!checked.success) return null;
  const serverProps: readonly string[] = definition.serverProps;
  const authorship = origin === 'import' ? { author: null, imported: true } : { author };
  return {
    id,
    kind,
    props: serverProps.includes('author') ? { ...checked.data, ...authorship } : checked.data,
    texts: Object.fromEntries(definition.textFields.map((field) => [field, emptyTextField(id)])),
    createdSeq: seq,
    changedSeqs: {},
  } as BoardObject;
}

/**
 * Names end up in the report about overruled changes even if the object is gone. Therefore they are
 * checked first, without knowing its kind.
 */
export function hasKnownNames(operation: Operation): boolean {
  switch (operation.op) {
    case 'set': {
      const { props, ifUnchangedSince = {} } = operation;
      return (
        Object.keys(props).every(isWritableProperty) &&
        Object.keys(ifUnchangedSince).every((name) => Object.hasOwn(props, name))
      );
    }
    case 'text':
      return isTextField(operation.field);
    case 'convert':
      // Whether the object can become this kind is checked with the object.
      return isObjectKind(operation.kind);
    default:
      return true;
  }
}

export function isAllowedChange(object: BoardObject, props: Record<string, unknown>): boolean {
  return kindDefinition(object.kind).changeSchema.safeParse(props).success;
}

/** The properties must have been checked before, here or on the server. */
export function withProps(object: BoardObject, props: Record<string, unknown>): BoardObject {
  const changed = { ...object, props: { ...object.props, ...props } } as BoardObject;
  return Object.values(props).includes(null) ? withoutLostTexts(changed) : changed;
}

/** Texts of removed entries leave the object, so that nobody receives them any more. */
function withoutLostTexts(object: BoardObject): BoardObject {
  const lost = Object.keys(object.texts).filter(
    (field) => entryFieldPattern.test(field) && !acceptsField(object, field),
  );
  if (lost.length === 0) return object;
  const texts = Object.entries(object.texts).filter(([field]) => !lost.includes(field));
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

/** The object as another kind. Its texts stay, those the new kind needs in addition are empty. */
export function withConversion(
  object: BoardObject,
  { kind, props, retained }: Conversion,
): BoardObject {
  const { textFields } = kindDefinition(kind);
  const missing = textFields.filter((field) => !Object.hasOwn(object.texts, field));
  const texts = Object.fromEntries(missing.map((field) => [field, emptyTextField(object.id)]));
  return {
    ...object,
    kind,
    props,
    texts: { ...object.texts, ...texts },
    retained,
  } as BoardObject;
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
