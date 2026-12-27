import type { BoardObject, ObjectOf, Operation } from '@zukumi/model';

type SizeAction = 'even_sizes' | 'free_sizes';

const isNote = (object: BoardObject): object is BoardObject & ObjectOf<'note'> =>
  object.kind === 'note';

/** Notes fit their text by themselves. Several can agree on one size, and give that up again. */
export function offeredSizes(objects: readonly BoardObject[]): SizeAction[] {
  const notes = objects.filter(isNote);
  return [
    ...(notes.length > 1 ? (['even_sizes'] as const) : []),
    ...(notes.some(({ props }) => props.fontSizeLimit !== null) ? (['free_sizes'] as const) : []),
  ];
}

/** Every note takes the largest size again that fits. */
export function freeSizes(objects: readonly BoardObject[]): Operation[] {
  return objects
    .filter(isNote)
    .filter(({ props }) => props.fontSizeLimit !== null)
    .map(({ id }) => ({ op: 'set', object: id, props: { fontSizeLimit: null } }));
}
