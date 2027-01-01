<script setup lang="ts">
import type { BoardDetails } from '@zukumi/model/service';

/** Who may export the board, for those who can change it. */
const { right } = defineProps<{ right: BoardDetails['exportRight'] }>();
const emit = defineEmits<{ settings: [] }>();

const text = useText();
</script>

<template>
  <div class="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6">
    <dl>
      <dt class="text-small text-ink-soft">{{ text('exporting.right.label') }}</dt>
      <dd>{{ text(`exporting.right.${right}`) }}</dd>
    </dl>
    <UButton
      color="neutral"
      variant="outline"
      :label="text('board.menu.settings')"
      @click="emit('settings')"
    />
  </div>
</template>
