import type { Id } from '../base.ts';
import type { NoteOrigin } from '../note-origin.ts';

type NewId = () => Id;

/** For a note the server does not know. */
export function newOrigin(newId: NewId): NoteOrigin {
  return { writer: newId(), base: 0 };
}

/** From now on, versions continue the one the server has confirmed or sent. */
export function confirmedOrigin(
  origin: NoteOrigin | undefined,
  version: number,
  newId: NewId,
): NoteOrigin {
  return { writer: origin?.writer ?? newId(), base: version };
}

/**
 * For a page that goes on from a version an earlier one has left. Another tab may do the same, so each
 * of them needs a name of its own.
 */
export function continuedOrigin(
  { origin, version }: { readonly origin: NoteOrigin | undefined; readonly version: number },
  newId: NewId,
): NoteOrigin | undefined {
  if (origin === undefined) return undefined;
  const { writer, base } = origin;
  return { writer: newId(), base, after: { writer, version } };
}
