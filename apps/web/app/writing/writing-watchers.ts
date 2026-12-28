import type { Id } from '@zukumi/model';
import { computed, watch, type ComputedRef } from 'vue';
import type { WritingContext } from './writing-context';
import type { WritingStarts } from './writing-starts';
import type { WritingSurroundings } from './writing-surroundings';

/** The one object whose text goes on with the next character. */
export function candidateIn({
  engineState,
  mayEdit,
  continuesChosen,
}: WritingSurroundings): ComputedRef<Id | null> {
  // Focusing a field on a touch screen brings up the keyboard, so there it takes a second tap.
  const hasFinePointer = matchMedia('(pointer: fine)').matches;
  return computed(() => {
    const state = engineState.value;
    if (!hasFinePointer || !mayEdit.value || !continuesChosen.value || state === null) return null;
    const isCalm = state.tool === 'select' && state.gesture === 'none';
    const isChosen = state.selection.length === 1 && state.selectedBy === 'pointer';
    return isCalm && isChosen ? (state.selection[0] ?? null) : null;
  });
}

/** Writing follows what the person chooses on the board and whether they may change it. */
export function followBoard(context: WritingContext, starts: WritingStarts): void {
  const { surroundings, candidate, object } = context;
  const { engineState, mayEdit } = surroundings;

  // Whoever has gone on to something else no longer wants to write in the object before.
  watch(
    () => engineState.value?.selection,
    (selection) => {
      dropWish(context, selection);
      const isElsewhere = selection !== undefined && selection.length > 0;
      if (isElsewhere && object.value !== null && !selection.includes(object.value))
        context.early?.leave();
    },
  );

  watch([candidate, () => engineState.value?.chosenCaption ?? null], ([id], [before]) => {
    const { writing } = context;
    if (writing === null || writing.isWriting) return;
    if (before !== null && writing.object === before) writing.end();
    starts.waitIn(id);
  });

  watch(mayEdit, (isAllowed) => {
    if (!isAllowed) context.writing?.interrupt();
  });
}

function dropWish(context: WritingContext, selection: readonly Id[] | undefined): void {
  const { wish, desk } = context;
  if (wish === null || selection?.includes(wish.object.id) === true) return;
  if (wish.draft) desk?.engine.setDraft(null);
  context.wish = null;
}
