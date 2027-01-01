import {
  captionProperty,
  connector,
  placeOfCaption,
  type CaptionPlace,
  type ConnectorProps,
} from './kinds/connector.ts';
import type { ObjectOf } from './objects.ts';
import type { Operation } from './operations.ts';
import { isBlank } from './rich-text.ts';
import { isSameValue } from './values.ts';
import { lastTextChange, textProperty } from './writes.ts';

/**
 * Properties to set once nothing is written in a text any more. The one every connector has goes back
 * into the middle, where the next one is expected.
 */
export function withoutCaption(
  props: ConnectorProps,
  field: string,
): Record<string, CaptionPlace | null> {
  const property = captionProperty(field);
  if (property === null || placeOfCaption(props, field) === null) return {};
  if (property !== 'textPlace') return { [property]: null };
  const { textPlace } = connector.defaults();
  return isSameValue(props.textPlace, textPlace) ? {} : { textPlace };
}

/**
 * Clears away a text that was left empty. Words of somebody else keep it, also those that have not
 * arrived here yet.
 */
export function tidiedCaption(line: ObjectOf<'connector'>, field: string): Operation[] {
  const { id: object, props: before, texts } = line;
  const props = withoutCaption(before, field);
  const text = texts[field];
  if (Object.keys(props).length === 0 || (text !== undefined && !isBlank(text.content))) return [];
  const ifUnchangedSince = { [textProperty(field)]: lastTextChange(line, field) };
  return [{ op: 'set', object, props, ifUnchangedSince }];
}
