<script setup lang="ts">
import { limits, type BoardDetails, type BoardSummary } from '@zukumi/model';
import { copyBoard } from '~/api/routes';
import { whenAllSaved } from '~/connection/saved-objects';
import DialogFrame from '~/look/DialogFrame.vue';

const { board } = defineProps<{ board: Pick<BoardSummary, 'id' | 'name'> }>();
const emit = defineEmits<{ close: []; created: [copy: BoardDetails] }>();

const text = useText();
const problemText = useProblemText();

/** Half of a character may stay at the end after shortening. */
const name = shallowRef(
  text('boards.copy.suggestion', { board: board.name })
    .slice(0, limits.boardNameCharacters)
    .replace(/\p{Cs}$/u, ''),
);
const withVoteResults = shallowRef(false);
const isBusy = shallowRef(false);
const problem = shallowRef<unknown>(null);
// Stays the same for every attempt, so that a repeated one finds the copy of the first.
const key = crypto.randomUUID();

async function create(): Promise<void> {
  const chosen = name.value.trim();
  if (isBusy.value || chosen === '') return;
  isBusy.value = true;
  problem.value = null;
  try {
    // The board may be open, and the server copies only what it has.
    await whenAllSaved();
    const choice = { name: chosen, withVoteResults: withVoteResults.value };
    emit('created', await copyBoard(board.id, choice, key));
  } catch (error) {
    problem.value = error;
  } finally {
    isBusy.value = false;
  }
}
</script>

<template>
  <DialogFrame :title="text('boards.copy.title', { board: board.name })" @close="emit('close')">
    <form class="flex flex-col gap-4" @submit.prevent="create">
      <UFormField :label="text('boards.copy.name')">
        <UInput
          v-model="name"
          required
          autofocus
          :maxlength="limits.boardNameCharacters"
          class="w-full"
        />
      </UFormField>
      <USwitch v-model="withVoteResults" :label="text('boards.copy.votes')" />
      <p class="text-small text-ink-soft">{{ text('boards.copy.hint') }}</p>
      <p v-if="problem" role="alert">{{ problemText(problem) }}</p>
      <div class="flex flex-wrap gap-2">
        <UButton type="submit" :label="text('boards.copy.create')" />
        <UButton
          color="neutral"
          variant="outline"
          :label="text('common.cancel')"
          @click="emit('close')"
        />
      </div>
    </form>
  </DialogFrame>
</template>
