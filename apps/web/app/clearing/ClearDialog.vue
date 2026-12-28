<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { NoteReactions } from '@zukumi/model/service';
import type { BoardSession } from '~/connection/board-session';
import DialogFrame from '~/look/DialogFrame.vue';
import { showNotice } from '~/notice/notices';
import { useWorkshopProblemText } from '~/workshop/use-attempt';
import { ClearSelection, type ClearingCounts } from './clear-selection';

/** Names the number of objects before their contents go. */
const { board, chosen, session, reactions, heightOf } = defineProps<{
  board: Id;
  chosen: readonly Id[];
  session: () => BoardSession | null;
  reactions: ReadonlyMap<Id, NoteReactions>;
  heightOf: (object: Id) => number | undefined;
}>();
const emit = defineEmits<{
  /** Says what has happened. It can be taken back. */
  done: [message: string];
  close: [];
}>();
const text = useText();
const problemText = useProblemText();
const explain = useWorkshopProblemText();
const counts = shallowRef<ClearingCounts | null>(null);
const isBusy = shallowRef(false);
/** Why nothing has been cleared. Without a version of before, there is no going on. */
const problem = shallowRef<string | null>(null);

const selection = new ClearSelection(chosen, {
  board,
  session,
  hasReactions: (note) => reactions.has(note),
  heightOf: (object) => heightOf(object),
  failed: (error) => {
    showNotice({ text: text('clearing.reactionsLeft', { reason: problemText(error) }) });
  },
});

/**
 * The harmless answer comes first, so that Enter alone clears nothing. A moment later the dialog knows
 * where the focus came from and can give it back.
 */
const vFocus = {
  mounted: async (button: HTMLElement) => {
    await nextTick();
    button.focus();
  },
};

const reasonFor = (error: unknown): string =>
  text('clearing.notCleared', { reason: explain(error) });

/** Whether there is something to do. Otherwise says why not. */
function hasSome({ cleared, kept }: ClearingCounts): boolean {
  if (cleared === 0)
    showNotice({ text: text(kept === 0 ? 'clearing.nothing' : 'clearing.onlyKept') });
  return cleared > 0;
}

const doneText = ({ cleared: count, kept }: ClearingCounts): string =>
  kept === 0 ? text('clearing.done', { count }) : text('clearing.partly', { count, kept });

onMounted(async () => {
  try {
    const found = await selection.count();
    if (hasSome(found)) counts.value = found;
    else emit('close');
  } catch (error) {
    showNotice({ text: reasonFor(error) });
    emit('close');
  }
});

async function clear(): Promise<void> {
  if (isBusy.value) return;
  isBusy.value = true;
  problem.value = null;
  try {
    const done = await selection.run();
    if (hasSome(done)) emit('done', doneText(done));
    emit('close');
  } catch (error) {
    problem.value = reasonFor(error);
  } finally {
    isBusy.value = false;
  }
}
</script>

<template>
  <DialogFrame
    v-if="counts"
    :title="text('clearing.title', { count: counts.cleared })"
    :description="text('clearing.hint')"
    @close="emit('close')"
  >
    <div class="flex flex-col gap-3">
      <p v-if="counts.kept > 0">{{ text('clearing.kept', { count: counts.kept }) }}</p>
      <p v-if="problem" role="alert">{{ problem }}</p>
      <div class="flex flex-wrap gap-2">
        <UButton
          v-focus
          color="neutral"
          variant="outline"
          :label="text('common.cancel')"
          @click="emit('close')"
        />
        <UButton
          :label="text(problem === null ? 'clearing.confirm' : 'common.retry')"
          :aria-disabled="isBusy"
          @click="clear"
        />
      </div>
    </div>
  </DialogFrame>
</template>
