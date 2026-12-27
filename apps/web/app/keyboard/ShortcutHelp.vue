<script setup lang="ts">
import type { CommandName } from '~/commands';
import DialogFrame from '~/look/DialogFrame.vue';
import { openMySpace } from '~/settings/my-space';
import ShortcutList from './ShortcutList.vue';

defineProps<{
  singleKeys: boolean;
  /** What does nothing on this board. */
  without: readonly CommandName[];
}>();
const emit = defineEmits<{ close: [] }>();
const text = useText();

function adjust(): void {
  emit('close');
  openMySpace(text('shortcuts.title'));
}
</script>

<template>
  <DialogFrame :title="text('shortcuts.title')" is-wide @close="emit('close')">
    <!-- Nothing in the list takes the focus, so the keyboard needs the list itself to scroll. -->
    <div
      class="-mx-4 -mb-4 px-4 pb-4 -outline-offset-2 sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-6"
      role="region"
      :aria-label="text('shortcuts.title')"
      tabindex="0"
    >
      <ShortcutList :single-keys="singleKeys" :without="without" />
      <UButton
        class="mt-6"
        color="neutral"
        variant="outline"
        :label="text('shortcuts.change')"
        @click="adjust"
      />
    </div>
  </DialogFrame>
</template>
