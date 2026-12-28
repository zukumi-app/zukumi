import type { WritingSession } from '@zukumi/engine';
import {
  creationLike,
  captionProperty,
  placeOfCaption,
  plainText,
  type BoardObject,
  type CreateOperation,
  type Id,
  type ObjectOf,
  type Operation,
  type OwnText,
  type RichText,
} from '@zukumi/model';
import type { TextField } from './text-field';
import type { WritingStart } from './writing-contract';
import type { WritingDocument } from './writing-document';

/** The open field with everything that belongs to it until it is closed. */
export interface CurrentWriting<Place = unknown> {
  readonly start: WritingStart<Place>;
  readonly document: WritingDocument;
  readonly writing: WritingSession;
  readonly field: TextField;
  isDraft: boolean;
  isWaiting: boolean;
  /** What the text said before, empty if it has come with this field. */
  readonly before: RichText;
  /** Its place in an object of the board has come with the first character. */
  readonly isNewPlace: boolean;
  /** News from the board that an input method has kept out. */
  hasNews: boolean;
  /** Kept texts of this field from before it was opened. */
  readonly keptBefore: ReadonlySet<Id>;
}

export function isEmpty({ content }: Pick<OwnText, 'content'>): boolean {
  return plainText(content).trim() === '';
}

/** What puts a draft on the board. Nothing if it is there already. */
export function draftOperations({
  isDraft,
  isNewPlace,
  start: { object, field },
}: CurrentWriting): Operation[] {
  if (!isDraft) return [];
  if (!isNewPlace || object.kind !== 'connector') return creationOf(object);
  const property = captionProperty(field);
  const place = placeOfCaption(object.props, field);
  return property === null || place === null
    ? []
    : [{ op: 'set', object: object.id, props: { [property]: place } }];
}

/** The draft of a text on a connector, with what others have changed about the connector since. */
export function draftOnConnector(
  { object: draft, field }: WritingStart<unknown>,
  connector: BoardObject | undefined,
): ObjectOf<'connector'> | null {
  if (connector?.kind !== 'connector' || draft.kind !== 'connector') return null;
  const property = captionProperty(field);
  const place = placeOfCaption(draft.props, field);
  if (property === null || place === null) return null;
  return { ...connector, props: { ...connector.props, [property]: place } };
}

/** Only the server names an author, and nobody else makes the sheet that stands for a hidden note. */
function creationOf(object: BoardObject): CreateOperation[] {
  return object.kind === 'hidden_sheet' ? [] : [creationLike(object, object.id)];
}
