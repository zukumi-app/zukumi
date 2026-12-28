import { importedAuthor } from '@zukumi/model';
import { loadBoardPeople } from '~/api/routes';
import { useAuthors } from '~/authors/use-authors';
import { showNotice } from '~/notice/notices';
import type { BoardCore } from './core';

export interface BoardAuthorshipPart {
  readonly authors: ReturnType<typeof useAuthors>;
  readonly shownAuthors: ComputedRef<{
    display: 'never' | 'on_hover' | 'always';
    names: Map<string, string>;
  }>;
  readonly authorDisplay: ComputedRef<'never' | 'on_hover' | 'always'>;
}

/** Who has written what. */
export function useBoardAuthorship(core: BoardCore): BoardAuthorshipPart {
  const { props } = core;

  /** Incognito nothing on the board names a person. */
  const authorDisplay = computed(() =>
    props.incognito === null ? props.board.authorDisplay : 'never',
  );
  const authors = useAuthors({
    display: () => authorDisplay.value,
    shared: (id) => core.desk?.session?.view.get(id),
    load: async () => (await loadBoardPeople(props.board.id)).people,
    nameOf: core.tellers.personName,
    imported: () => core.tellers.text('people.imported'),
    failed: (error) => {
      showNotice({ text: core.tellers.problemText(error) });
    },
  });

  /** A new object only if something has changed, because the engine draws every note again then. */
  const shownAuthors = computed(() => ({
    display: authorDisplay.value,
    names: new Map([
      ...authors.names.value,
      [importedAuthor, core.tellers.text('people.imported')],
    ]),
  }));

  return { authors, shownAuthors, authorDisplay };
}
