import {
  captionLookOf,
  changedObject,
  isReadText,
  styleOf,
  widthWithLetters,
  withCaptionLook,
  type AnyInk,
  type BoardObject,
  type ObjectOf,
} from '@zukumi/model';
import type { Resized } from './cell-look';

/** Size of all words of an object that keeps it as a property. */
export type ObjectSize =
  | { readonly whole: number }
  /** The largest for words that fit themselves into their object, `null` for none chosen. */
  | { readonly limit: number | null };

type Sized = ObjectOf<'text' | 'shape'> & BoardObject;

function isSized(object: BoardObject): object is Sized {
  const { kind } = object;
  return (kind === 'text' || kind === 'shape') && !isReadText(object);
}

/** `null` for an object that has none, or where signs decide about it. */
export function objectSizeOf(object: BoardObject, field: string): ObjectSize | null {
  if (object.kind === 'connector') return { whole: captionLookOf(object.props, field).fontSize };
  if (object.kind === 'note') return { limit: object.props.fontSizeLimit };
  return isSized(object) ? { whole: object.props.fontSize } : null;
}

export function resizedObject(
  object: BoardObject,
  field: string,
  fontSize: number | null,
): Resized | null {
  if (object.kind === 'connector') return withOwn(object, field, { fontSize });
  if (object.kind === 'note') {
    const props = { fontSizeLimit: fontSize };
    return object.props.fontSizeLimit === fontSize
      ? null
      : resized(changedObject(object, props), props);
  }
  if (!isSized(object) || fontSize === null || object.props.fontSize === fontSize) return null;
  if (object.kind !== 'text') {
    const props = { fontSize };
    return resized(changedObject(object, props), props);
  }
  const props = { fontSize, width: widthWithLetters(object.props, fontSize) };
  return resized(changedObject(object, props), props);
}

/** A colour or style for all words of a text on a line stays when the line gets another one. */
export function withOwnLook(object: BoardObject, field: string): Resized | null {
  return object.kind === 'connector' ? withOwn(object, field, { ownLook: true }) : null;
}

function withOwn(
  object: BoardObject & ObjectOf<'connector'>,
  field: string,
  look: Parameters<typeof withCaptionLook>[2],
): Resized | null {
  const props = withCaptionLook(object.props, field, look);
  return Object.keys(props).length === 0 ? null : resized(changedObject(object, props), props);
}

/** The colour that an object keeps for all of its words, `null` if only the words have one. */
export function objectInkOf(object: BoardObject): AnyInk | null {
  return isReadText(object) ? null : (styleOf(object).ink ?? null);
}

export function recoloredObject(object: BoardObject, ink: AnyInk): Resized | null {
  if (objectInkOf(object) === ink) return null;
  if (object.kind === 'text') {
    const props = { color: ink };
    return resized(changedObject(object, props), props);
  }
  if (object.kind !== 'shape') return null;
  const props = { textColor: ink };
  return resized(changedObject(object, props), props);
}

function resized(object: BoardObject, props: Readonly<Record<string, unknown>>): Resized {
  return { object, operation: { op: 'set', object: object.id, props } };
}
