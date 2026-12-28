<script setup lang="ts">
import { limits } from '@zukumi/model';
import type { BoardSummary } from '@zukumi/model/service';
import DialogFrame from '~/look/DialogFrame.vue';

/** Changes the name without opening the board. */
const { board } = defineProps<{ board: BoardSummary }>();
const emit = defineEmits<{ close: []; rename: [name: string] }>();
const text = useText();
const name = shallowRef(board.name);

function save(): void {
  const chosen = name.value.trim();
  if (chosen === '') return;
  if (chosen === board.name) emit('close');
  else emit('rename', chosen);
}
</script>

<template>
  <DialogFrame :title="text('boards.rename.title')" @close="emit('close')">
    <form class="flex flex-col gap-4" @submit.prevent="save">
      <UFormField :label="text('boards.rename.name')">
        <UInput
          v-model="name"
          required
          autofocus
          :maxlength="limits.boardNameCharacters"
          class="w-full"
          @focus="($event.target as HTMLInputElement).select()"
        />
      </UFormField>
      <div class="flex flex-wrap gap-2">
        <UButton type="submit" :label="text('boards.rename.save')" />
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
