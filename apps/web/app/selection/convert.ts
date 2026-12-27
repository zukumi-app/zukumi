import { isConvertible, type BoardObject, type Operation } from '@zukumi/model';

const targets = { convert_note: 'note', convert_shape: 'shape' } as const;
export type ConvertAction = keyof typeof targets;

/** Only when all of them can change their kind, and at least one of them would. */
export function offeredConversions(objects: readonly BoardObject[]): ConvertAction[] {
  if (!objects.every(({ kind }) => isConvertible(kind))) return [];
  return (Object.keys(targets) as ConvertAction[]).filter((action) =>
    objects.some(({ kind }) => kind !== targets[action]),
  );
}

/** Text, place and connectors stay. What the new kind cannot show is kept for the way back. */
export function convertOperations(
  objects: readonly BoardObject[],
  action: ConvertAction,
): Operation[] {
  const kind = targets[action];
  return objects
    .filter((object) => object.kind !== kind)
    .map(({ id }) => ({ op: 'convert', object: id, kind }));
}
