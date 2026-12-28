import { importedAuthor, noteAuthorOf, type BoardObject, type Id } from '@zukumi/model';
import type { AuthorDisplay, PersonRef } from '@zukumi/model/service';
import { computed, shallowRef, type ComputedRef } from 'vue';

export interface AuthorSource {
  /** What the board has chosen for everybody. */
  display: () => AuthorDisplay;
  /** Only what everybody sees. Drafts and hidden notes never show an author. */
  shared: (id: Id) => BoardObject | undefined;
  load: () => Promise<readonly PersonRef[]>;
  nameOf: (person: PersonRef) => string;
  /** What stands at notes from a file, which nobody here has written. */
  imported: () => string;
  failed: (error: unknown) => void;
}

/** Names of the people who have created the notes of a board. */
export function useAuthors({ display, shared, load, nameOf, imported, failed }: AuthorSource): {
  /** Empty as long as the board shows no names. */
  names: ComputedRef<ReadonlyMap<Id, string>>;
  /** Looks up who has written these objects, if that is not known yet. */
  notice: (ids: Iterable<Id>) => void;
  /** `null` without an author, which is no fault: anonymous notes have none. */
  authorOf: (object: BoardObject) => string | null;
} {
  const people = shallowRef<readonly PersonRef[]>([]);
  /** Nobody is asked for twice, because people who have left stay unknown. */
  const asked = new Set<Id>();

  const names = computed<ReadonlyMap<Id, string>>(
    () =>
      new Map(
        display() === 'never' ? [] : people.value.map((person) => [person.id, nameOf(person)]),
      ),
  );

  function notice(ids: Iterable<Id>): void {
    if (display() === 'never') return;
    const before = asked.size;
    for (const id of ids) {
      const author = writerOf(shared(id));
      if (author !== null && author !== importedAuthor) asked.add(author);
    }
    if (asked.size === before) return;
    load()
      .then((loaded) => {
        people.value = loaded;
      })
      .catch((error: unknown) => {
        asked.clear();
        failed(error);
      });
  }

  function authorOf({ id }: BoardObject): string | null {
    const author = writerOf(shared(id));
    if (author === null || display() === 'never') return null;
    return author === importedAuthor ? imported() : (names.value.get(author) ?? null);
  }

  return { names, notice, authorOf };
}

function writerOf(object: BoardObject | undefined): Id | null {
  return object?.kind === 'note' ? noteAuthorOf(object.props) : null;
}
