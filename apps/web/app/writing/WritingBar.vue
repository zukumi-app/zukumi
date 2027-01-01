<script setup lang="ts">
import { paperColors, type AnyPaper, type BoardObject } from '@zukumi/model';
import ColorChoice from '~/selection/ColorChoice.vue';
import { besideField, resumeWriting } from '~/selection/resume-writing';
import { useCoveredHeight } from '~/look/use-covered-height';
import { focusFirst } from './focus-first';
import type { BarWish } from './text-field';
import TextTools from './TextTools.vue';
import type { BarCommand, ShownFormat } from './writing-contract';

type NoteObject = Extract<BoardObject, { kind: 'note' }>;

/** Stands above the keyboard on touch screens and does what Tab and Escape do elsewhere. */
const { note, format, isOnPaper } = defineProps<{
  /** The note being written in, `null` for everything else. */
  note: NoteObject | null;
  format: ShownFormat | null;
  isOnPaper: boolean;
}>();
const emit = defineEmits<{
  next: [];
  done: [];
  color: [color: AnyPaper];
  run: [command: BarCommand];
  back: [];
}>();
defineSlots<{ default?: () => unknown }>();
const text = useText();

provide(besideField, true);
provide(resumeWriting, () => {
  emit('back');
});
const tokenOf = (color: AnyPaper): string => `note-${color}`;

const covered = useCoveredHeight();
const bar = useTemplateRef<HTMLElement>('bar');
const choices = useTemplateRef<HTMLElement>('choices');
const tools = useTemplateRef<{ askLink: () => Promise<void> }>('tools');

function ask(wish: BarWish): void {
  if (wish === 'link') void tools.value?.askLink();
  else focusFirst(choices.value);
}

defineExpose({ bar, ask });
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
    <div
      ref="choices"
      class="flex min-w-0 items-end gap-3 overflow-x-auto"
      @keydown.esc.stop.prevent="emit('back')"
    >
      <slot />
      <TextTools
        v-if="format"
        ref="tools"
        :format="format"
        :is-on-paper="isOnPaper"
        @run="emit('run', $event)"
        @back="emit('back')"
      />
      <ColorChoice
        v-if="note"
        :colors="paperColors"
        :label="text('note.color')"
        :token-of="tokenOf"
        :chosen="note.props.color"
        usual="straw"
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
