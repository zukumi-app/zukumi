import type { BoardObject } from '@zukumi/model';

export type Authorship =
  | { readonly type: 'named'; readonly name: string }
  /** Nobody can find out, neither here nor on the server. */
  | { readonly type: 'nobody' }
  /** The board shows no names, or this kind of object has none. */
  | { readonly type: 'unsaid' };

/** What can be said about the origin of an object. */
export function authorshipOf(
  object: BoardObject,
  authorOf: (object: BoardObject) => string | null,
): Authorship {
  if (object.kind !== 'note' || object.props.imported === true) return { type: 'unsaid' };
  if (object.props.author === null) return { type: 'nobody' };
  const name = authorOf(object);
  return name === null ? { type: 'unsaid' } : { type: 'named', name };
}
