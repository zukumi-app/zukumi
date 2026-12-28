<script setup lang="ts">
import { limits } from '@zukumi/model';
import type { BoardCopy, BoardSummary } from '@zukumi/model/service';
import DialogFrame from '~/look/DialogFrame.vue';

const { board } = defineProps<{ board: Pick<BoardSummary, 'id' | 'name'> }>();
const emit = defineEmits<{ close: []; copy: [choice: BoardCopy] }>();

const text = useText();

/** Half of a character may stay at the end after shortening. */
const name = shallowRef(
  text('boards.copy.suggestion', { board: board.name })
    .slice(0, limits.boardNameCharacters)
    .replace(/\p{Cs}$/u, ''),
);
const withVoteResults = shallowRef(false);

function create(): void {
  const chosen = name.value.trim();
  if (chosen !== '') emit('copy', { name: chosen, withVoteResults: withVoteResults.value });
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
