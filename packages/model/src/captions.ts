import {
  captionField,
  captionProperty,
  placeOfCaption,
  type CaptionPlace,
  type ConnectorProps,
} from './kinds/connector.ts';
import { compareText } from './kinds/definition.ts';
import type { ObjectOf } from './objects.ts';
import { isBlank } from './rich-text.ts';
import { without } from './typed-object.ts';
import { isSameValue } from './values.ts';

/** How a text on a connector stands and how large it is. */
export type CaptionLook = Pick<ConnectorProps, 'textDirection' | 'fontSize'>;

/** A text on a connector. */
export interface Caption extends CaptionPlace {
  readonly field: string;
}

/** Everything written on a connector, along its way. */
export function captionsOf({
  props,
  texts,
}: Pick<ObjectOf<'connector'>, 'props' | 'texts'>): Caption[] {
  return captionFieldsOf(props)
    .flatMap((field): Caption[] => {
      const place = placeOfCaption(props, field);
      const content = texts[field]?.content;
      return place === null || content === undefined || isBlank(content)
        ? []
        : [{ field, ...place }];
    })
    .sort((a, b) => {
      const byPlace = a.at - b.at;
      const isDecided = byPlace !== 0 && !Number.isNaN(byPlace);
      return isDecided ? byPlace : compareText(a.field, b.field);
    });
}

/** New places of texts, as properties to set. */
export type CaptionPlaces = Readonly<{
  textPlace?: CaptionPlace;
  [caption: `captions/${string}`]: CaptionPlace;
}>;

/** The look of a text: its own, or else that of the connector. */
export function captionLookOf(props: ConnectorProps, field: string): CaptionLook {
  const { textDirection, fontSize } = { ...props, ...placeOfCaption(props, field) };
  return { textDirection, fontSize };
}

type OwnLook = Pick<CaptionPlace, 'textDirection' | 'fontSize' | 'ownLook'>;
type OwnLookChange = { readonly [Name in keyof OwnLook]?: OwnLook[Name] | null };

/**
 * Properties to set for a text to look different from the others. With `null` it follows the
 * connector again.
 */
export function withCaptionLook(
  props: ConnectorProps,
  field: string,
  change: OwnLookChange,
): CaptionPlaces {
  const property = captionProperty(field);
  const place = placeOfCaption(props, field);
  if (property === null || place === null) return {};
  const bare = without(place, 'textDirection', 'fontSize', 'ownLook');
  const next: CaptionPlace = { ...bare, ...chosenIn({ ...place, ...change }) };
  if (isSameValue(place, next)) return {};
  return property === 'textPlace' ? { textPlace: next } : { [property]: next };
}

function chosenIn({
  textDirection = null,
  fontSize = null,
  ownLook = null,
}: OwnLookChange): OwnLook {
  return {
    ...(textDirection !== null && { textDirection }),
    ...(fontSize !== null && { fontSize }),
    ...(ownLook !== null && { ownLook }),
  };
}

/** The fields of all texts, also of those nothing is written in. */
export function captionFieldsOf(props: ConnectorProps): string[] {
  const further = Object.entries(props).flatMap(([name, value]) => {
    const [collection, id] = name.split('/');
    return collection === 'captions' && id !== undefined && value !== null ? captionField(id) : [];
  });
  return ['text', ...further];
}
