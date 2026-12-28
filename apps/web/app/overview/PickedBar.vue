<script setup lang="ts">
import type { PickedBoards } from './use-picked';

/** What to do with the picked boards. Stays in view while the list is long. */
const { picked } = defineProps<{ picked: PickedBoards }>();
const emit = defineEmits<{ move: []; trash: []; end: [] }>();
const text = useText();
const { boards, progress } = picked;

function begin(event: 'move' | 'trash'): void {
  if (progress.value !== null) return;
  if (event === 'move') emit('move');
  else emit('trash');
}
</script>

<template>
  <div
    role="group"
    :aria-label="text('overview.pickedBoards')"
    class="floating sticky bottom-3 z-2 flex flex-wrap items-center gap-2 px-3 py-2"
  >
    <p role="status" class="me-auto text-label">
      {{
        progress === null
          ? text('overview.picked', { count: boards.length })
          : text('overview.workingOn', { count: progress.all })
      }}
    </p>
    <!-- Changes with each board, which would be too much to listen to. -->
    <p v-if="progress" aria-hidden="true" class="text-small tabular-nums">
      {{ text('overview.progress', { done: progress.done, all: progress.all }) }}
    </p>
    <UButton
      color="neutral"
      variant="outline"
      :label="text('overview.movePicked')"
      :disabled="boards.length === 0"
      :aria-disabled="progress !== null"
      @click="begin('move')"
    />
    <UButton
      color="neutral"
      variant="outline"
      :label="text('overview.trashPicked')"
      :disabled="boards.length === 0"
      :aria-disabled="progress !== null"
      @click="begin('trash')"
    />
    <UButton
      color="neutral"
      variant="ghost"
      :label="text('overview.endPicking')"
      @click="emit('end')"
    />
  </div>
</template>
