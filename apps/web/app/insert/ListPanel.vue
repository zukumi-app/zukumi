<script setup lang="ts">
import { useFocusFirst } from '~/look/focus-first';
import PanelHead from '~/look/PanelHead.vue';
import { isOffered } from './building-blocks';
import type { ListTarget } from './list-insertion';
import { isTableTooLarge } from './new-table';
import { countNotes, isTable, mostNotes, noteRows, type NoteRows } from './note-rows';

/** Turns lines into notes, or a table into a table. The board shows it while the person types. */
const { initial } = defineProps<{ initial: string }>();
const emit = defineEmits<{
  typed: [text: string];
  preview: [rows: NoteRows, target: ListTarget];
  insert: [];
  close: [];
}>();

/** Laying out hundreds of notes takes longer than a keystroke may. */
const previewPause = 100;

const text = useText();
useFocusFirst(useTemplateRef<HTMLElement>('panel'));
const content = shallowRef(initial);
watch(content, (typed) => {
  emit('typed', typed);
});
const rows = computed(() => noteRows(content.value));
const count = computed(() => countNotes(rows.value));

const wanted = shallowRef<ListTarget>('table');
const hasChoice = computed(() => isOffered('table') && isTable(content.value));
const target = computed(() => (hasChoice.value ? wanted.value : 'notes'));
const targets = computed(() =>
  (['table', 'notes'] as const).map((value) => ({ value, label: text(`insert.as.${value}`) })),
);
const problem = computed(() => {
  if (target.value === 'table') return isTableTooLarge(rows.value) && text('insert.tooLarge');
  const surplus = count.value - mostNotes;
  return surplus > 0 && text('insert.tooMany', { most: mostNotes, count: surplus });
});

let timer: ReturnType<typeof setTimeout> | undefined;
watch(
  [rows, target],
  () => {
    clearTimeout(timer);
    timer = setTimeout(preview, previewPause);
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  clearTimeout(timer);
});

function preview(): void {
  emit('preview', rows.value, target.value);
}

function insert(): void {
  if (count.value === 0 || problem.value !== false) return;
  clearTimeout(timer);
  preview();
  emit('insert');
}
</script>

<template>
  <div
    ref="panel"
    role="dialog"
    :aria-label="text('insert.list')"
    class="floating min-h-0 overflow-y-auto px-4 pt-3 pb-4"
    data-area="panel"
    @keydown.esc.stop="emit('close')"
  >
    <form
      class="flex flex-col gap-3"
      @submit.prevent="insert"
      @keydown.ctrl.enter.prevent="insert"
      @keydown.meta.enter.prevent="insert"
    >
      <PanelHead :title="text('insert.list')" @close="emit('close')" />
      <UFormField :label="text('insert.lines')" :help="text('insert.linesHint')" :error="problem">
        <UTextarea v-model="content" :rows="8" class="w-full" />
      </UFormField>
      <URadioGroup
        v-if="hasChoice"
        v-model="wanted"
        orientation="horizontal"
        :legend="text('insert.as.label')"
        :items="targets"
      />
      <div class="flex items-center justify-between gap-3">
        <p role="status" class="text-small tabular-nums">
          {{ target === 'notes' ? text('insert.count', { count }) : '' }}
        </p>
        <UButton
          type="submit"
          :label="text('insert.confirm')"
          :disabled="count === 0 || problem !== false"
        />
      </div>
    </form>
  </div>
</template>
