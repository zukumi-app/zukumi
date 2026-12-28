<script setup lang="ts">
import PanelHead from './PanelHead.vue';
import { useReturnFocus } from './return-focus';

/** Content beside the board, which stays usable. */
const { title } = defineProps<{ title: string }>();
const emit = defineEmits<{ close: [] }>();
defineSlots<{ default?: () => unknown; top?: () => unknown }>();
const panel = useTemplateRef<HTMLElement>('panel');
const head = useTemplateRef<{ focusTitle: () => void }>('head');
useReturnFocus(panel);

defineExpose({
  /** For when nothing in the panel is left to take the focus. */
  focusTitle: () => {
    head.value?.focusTitle();
  },
});
</script>

<template>
  <aside
    ref="panel"
    tabindex="-1"
    class="floating flex min-h-0 flex-1 flex-col overflow-hidden outline-none"
    data-area="panel"
    :aria-label="title"
    @keydown.esc.stop="emit('close')"
  >
    <PanelHead ref="head" class="px-4 py-3" :title="title" @close="emit('close')" />
    <slot name="top" />
    <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-3"><slot /></div>
  </aside>
</template>
