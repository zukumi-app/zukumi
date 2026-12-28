<script setup lang="ts">
import { paperColors, type BoardObject, type PaperColor } from '@zukumi/model';
import ColorSwatches from '~/look/ColorSwatches.vue';
import { useCoveredHeight } from '~/look/use-covered-height';
import type { TextCommand } from './text-commands';
import type { BarWish, TextFormat } from './text-field';
import TextTools from './TextTools.vue';

type NoteObject = Extract<BoardObject, { kind: 'note' }>;

/** Stands above the keyboard on touch screens and does what Tab and Escape do elsewhere. */
const { note, format, isOnPaper } = defineProps<{
  /** The note being written in, `null` for everything else. */
  note: NoteObject | null;
  format: TextFormat | null;
  isOnPaper: boolean;
}>();
const emit = defineEmits<{
  next: [];
  done: [];
  color: [color: PaperColor];
  run: [command: TextCommand];
  back: [];
}>();
const text = useText();

const covered = useCoveredHeight();
const bar = useTemplateRef<HTMLElement>('bar');
const tools = useTemplateRef<{ ask: (wish: BarWish) => void }>('tools');

defineExpose({ bar, ask: (wish: BarWish) => tools.value?.ask(wish) });
</script>

<template>
  <!-- Pressing a button must not take the focus from the field, or the keyboard would close. -->
  <div
    ref="bar"
    class="bar fixed inset-x-0 bottom-0 z-30 items-center gap-2 border-t border-line bg-raised p-2"
    :style="{ paddingBottom: `${covered + 8}px` }"
    @pointerdown.prevent
  >
    <UButton
      v-if="note"
      color="neutral"
      variant="outline"
      class="min-h-11 shrink-0"
      :label="text('writing.next')"
      @click="emit('next')"
    />
    <div class="flex min-w-0 items-start gap-3 overflow-x-auto">
      <TextTools
        v-if="format"
        ref="tools"
        :look="format.look"
        :is-on-paper="isOnPaper"
        @run="emit('run', $event)"
        @back="emit('back')"
      />
      <ColorSwatches
        v-if="note"
        :colors="paperColors"
        :label="text('note.color')"
        :token-of="(color) => `note-${color}`"
        :chosen="note.props.color"
        @choose="emit('color', $event)"
      />
    </div>
    <UButton
      class="ms-auto min-h-11 shrink-0"
      :label="text('writing.done')"
      @click="emit('done')"
    />
  </div>
</template>

<style scoped>
.bar {
  display: none;
}

@media (pointer: coarse) {
  .bar {
    display: flex;
  }
}
</style>
