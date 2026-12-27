import { type Id } from './base.ts';
import { type BoardObject, type ObjectOf } from './objects.ts';

type Pad = ObjectOf<'pad'>;

/** Names the pad a note comes from together with its writer, `null` if it counts for nobody. */
export function takenKey({ kind, props }: BoardObject): string | null {
  if (kind !== 'note' || props.pad === null || props.author === null) return null;
  return keyFor(props.pad, props.author);
}

export function keyFor(pad: Id, person: Id): string {
  return `${pad}/${person}`;
}

/** Notes from the pad that a person has on the board. Whoever deletes one may take another. */
export function countTaken(objects: Iterable<BoardObject>, pad: Id, person: Id): number {
  const wanted = keyFor(pad, person);
  let count = 0;
  for (const object of objects) if (takenKey(object) === wanted) count += 1;
  return count;
}

/** `null` if the person may take a note, else why not. Only a pad with a limit asks for the count. */
export function takingRefusal(
  { props: { assignee, limit } }: Pad,
  person: Id,
  taken: () => number,
): 'forbidden' | 'limit_reached' | null {
  if (assignee !== null && assignee !== person) return 'forbidden';
  if (limit === null) return null;
  return taken() < limit ? null : 'limit_reached';
}
