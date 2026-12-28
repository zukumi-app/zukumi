<script setup lang="ts">
import PanelHead from '~/look/PanelHead.vue';

/** Frame around the choices for several notes. The board shows what would happen. */
const { title, canApply } = defineProps<{ title: string; canApply: boolean }>();
const emit = defineEmits<{ apply: []; close: [] }>();
defineSlots<{ default?: () => unknown; actions?: () => unknown }>();
const text = useText();

/** Enter in the last field and the button must not apply twice. Taken back if applying has failed. */
const isApplied = defineModel<boolean>('applied', { default: false });

function apply(): void {
  if (!canApply || isApplied.value) return;
  isApplied.value = true;
  emit('apply');
}
</script>

<template>
  <div
    role="dialog"
    :aria-label="title"
    class="floating max-h-full overflow-y-auto px-4 pt-3 pb-4"
    data-area="panel"
    @keydown.esc.stop="emit('close')"
  >
    <form class="flex flex-col gap-4" @submit.prevent="apply">
      <PanelHead :title="title" @close="emit('close')" />
      <slot />
      <div class="flex flex-wrap items-center gap-2">
        <UButton type="submit" :label="text('notes.apply')" :disabled="!canApply || isApplied" />
        <slot name="actions" />
      </div>
    </form>
  </div>
</template>
