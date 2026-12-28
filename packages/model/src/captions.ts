import {
  captionField,
  placeOfCaption,
  type CaptionPlace,
  type ConnectorProps,
} from './kinds/connector.ts';
import { compareText } from './kinds/definition.ts';
import type { ObjectOf } from './objects.ts';
import { isBlank } from './rich-text.ts';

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

/** The fields of all texts, also of those nothing is written in. */
export function captionFieldsOf(props: ConnectorProps): string[] {
  const further = Object.entries(props).flatMap(([name, value]) => {
    const [collection, id] = name.split('/');
    return collection === 'captions' && id !== undefined && value !== null ? captionField(id) : [];
  });
  return ['text', ...further];
}
