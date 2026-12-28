import {
  acceptsField,
  captionProperty,
  isAllowedChange,
  newObject,
  type BoardObject,
} from '@zukumi/model';
import type { BegunText } from './begun-texts';

/** The object a text from before the reload belongs to, `null` if it has no place any more. */
export function targetOf(
  { object: id, field, draft }: BegunText,
  known: BoardObject | undefined,
): BoardObject | null {
  if (known !== undefined) return withPlaceFor(field, known, draft);
  return draft === null ? null : newObject({ op: 'create', object: id, ...draft }, null, 0);
}

/** The place of a text on a connector may not have been saved before the reload. */
function withPlaceFor(
  field: string,
  object: BoardObject,
  draft: BegunText['draft'],
): BoardObject | null {
  if (acceptsField(object, field)) return object;
  const property = captionProperty(field);
  const props = property === null ? {} : { [property]: draft?.props[property] };
  if (object.kind !== 'connector' || !isAllowedChange(object, props)) return null;
  const placed = { ...object, props: { ...object.props, ...props } };
  return acceptsField(placed, field) ? placed : null;
}
