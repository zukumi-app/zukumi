import {
  captionProperty,
  connector,
  placeOfCaption,
  type CaptionPlace,
  type ConnectorProps,
} from './kinds/connector.ts';
import { isSameValue } from './values.ts';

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
