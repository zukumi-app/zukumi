import { notesInStack, type DocumentView, type Id, type ObjectOf } from '@zukumi/model';

export type StackedNote = ObjectOf<'note'>;

/** The notes of a stack, the top one first. */
export function stackedNotes(stack: Id, view: DocumentView): StackedNote[] {
  return notesInStack(stack, view).flatMap((id) => {
    const note = view.get(id);
    return note?.kind === 'note' ? note : [];
  });
}
