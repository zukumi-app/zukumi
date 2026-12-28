import {
  emptyTextField,
  newObject,
  type BoardObject,
  type CreateOperation,
  type Id,
  type Operation,
  type OwnText,
  type RichText,
  type TextField,
} from '@zukumi/model';

export type TextUpdate = (content: RichText, field: TextField) => string;

/** An object with its texts by field, before anybody else sees it. */
export interface PlannedObject {
  readonly operation: CreateOperation;
  readonly texts: Readonly<Record<string, string>>;
}

export interface NewTexts {
  readonly operations: Operation[];
  readonly texts: OwnText[];
}

/** Writes texts, by field, into an object that is just being created. */
export function newTexts(
  object: Id,
  byField: Readonly<Record<string, string>>,
  textUpdate: TextUpdate,
): NewTexts {
  const texts = Object.entries(byField).map(([field, text]) => ({
    object,
    field,
    content: richText(text),
  }));
  const operations = texts.map(({ field, content }): Operation => {
    const update = textUpdate(content, emptyTextField(object));
    return { op: 'text', object, field, generation: object, update };
  });
  return { operations, texts };
}

export function richText(text: string): RichText {
  return {
    type: 'doc',
    content: text
      .split('\n')
      .map((line) =>
        line === ''
          ? { type: 'paragraph' }
          : { type: 'paragraph', content: [{ type: 'text', text: line }] },
      ),
  };
}

/** The objects as they will look. */
export function previewOf(planned: readonly PlannedObject[]): BoardObject[] {
  return planned.flatMap(({ operation, texts }) => {
    const object = newObject(operation, null, 0);
    if (object === null) return [];
    const fields = Object.entries(texts).map(([field, text]): [string, TextField] => [
      field,
      { ...emptyTextField(object.id), content: richText(text) },
    ]);
    return [{ ...object, texts: { ...object.texts, ...Object.fromEntries(fields) } }];
  });
}

/** What puts the objects with their texts on the board. */
export function creationsOf(planned: readonly PlannedObject[], textUpdate: TextUpdate): NewTexts {
  const parts = planned.map(({ operation, texts: byField }) => {
    const { operations, texts } = newTexts(operation.object, byField, textUpdate);
    return { operations: [operation, ...operations], texts };
  });
  return {
    operations: parts.flatMap(({ operations }) => operations),
    texts: parts.flatMap(({ texts }) => texts),
  };
}
