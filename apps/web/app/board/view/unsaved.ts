import type { Id } from '@zukumi/model';
import type { StoredHiddenNote } from '~/rounds/hidden-storage';
import type { BoardCore } from './core';

export interface BoardUnsavedPart {
  readonly insertText: (id: Id) => Promise<void>;
  readonly adoptChange: (transaction: Id) => Promise<void>;
  readonly discardChange: (transaction: Id) => void;
  readonly addLateNote: (note: StoredHiddenNote) => Promise<void>;
}

/** Puts on the board what could not be saved. */
export function useBoardUnsaved(core: BoardCore): BoardUnsavedPart {
  const { props } = core;

  async function insertText(id: Id): Promise<void> {
    await core.desk?.session?.insertText(id, core.returning.freeNotePlace());
  }

  /** The note is only forgotten here once it is on the board or its text is kept. */
  async function addLateNote(note: StoredHiddenNote): Promise<void> {
    const outcome =
      core.desk?.session?.isAdded(note) === true ? 'added' : await props.addLate(note);
    if (outcome === 'added') core.desk?.session?.forgetLate(note.draft.id);
    if (outcome === 'too_late') core.desk?.session?.keepLate(note);
  }

  async function adoptChange(transaction: Id): Promise<void> {
    await core.desk?.session?.adopt(transaction, core.returning.freeNotePlace());
  }

  /** Its pictures may be on their way once more, and would appear nevertheless. */
  function discardChange(transaction: Id): void {
    core.contents.pictures.forget(core.desk?.session?.discard(transaction) ?? []);
  }

  return { insertText, adoptChange, discardChange, addLateNote };
}
