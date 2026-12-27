import { labelsOf, limits, type Id, type ObjectOf, type Operation } from '@zukumi/model';

type Card = ObjectOf<'card'>;

const prefix = 'labels/';
export const mostLabels = 10;

/** `null` for an empty name, one the card already has, or one too many. */
export function addLabel(card: Card, name: string, id: Id): Operation | null {
  const label = name.replaceAll(/\s+/g, ' ').trim().slice(0, limits.labelCharacters);
  const known = labelsOf(card.props).map(({ value }) => value.toLocaleLowerCase());
  if (label === '' || known.includes(label.toLocaleLowerCase()) || known.length >= mostLabels) {
    return null;
  }
  return { op: 'set', object: card.id, props: { [`${prefix}${id}`]: label } };
}

export function removeLabel({ id: object }: Card, id: Id): Operation {
  return { op: 'set', object, props: { [`${prefix}${id}`]: null } };
}
