<script setup lang="ts">
import {
  arrangeInColumns,
  offeredSortKeys,
  type ColumnTitle,
  type Id,
  type SortFacts,
  type SortKey,
} from '@zukumi/model';
import type { AuthorDisplay } from '@zukumi/model/service';
import ArrangePanel from './ArrangePanel.vue';
import { colorWord } from '~/selection/color-word';
import type { Note, TitledColumn } from './column-plan';
import { loadCommonWords } from './common-words';

/** Sorts notes into columns by what they have in common. */
const { notes, votes, authorDisplay, language, nameOf } = defineProps<{
  notes: readonly Note[];
  /** Of the last vote, empty without one. */
  votes: ReadonlyMap<Id, number>;
  authorDisplay: AuthorDisplay;
  /** Of the contents, not of the interface. */
  language: string;
  nameOf: (person: Id) => string | null;
}>();
const emit = defineEmits<{ preview: [columns: TitledColumn[]]; apply: []; close: [] }>();
const text = useText();

const by = shallowRef<SortKey>('color');
const commonWords = shallowRef<SortFacts['commonWords']>(new Set());

const items = computed(() =>
  offeredSortKeys({ votes, authorDisplay }).map((value) => ({
    value,
    label: text(`notes.sort.${value}`),
    ...(value === 'keyword' && { description: text('notes.sort.keywordHint') }),
  })),
);

function titleOf(title: ColumnTitle): string {
  switch (title.type) {
    case 'color':
      return colorWord(title.color, text);
    case 'label':
      return title.label;
    case 'person':
      return nameOf(title.person) ?? text('notes.column.person');
    case 'votes':
      return text('notes.column.votes', { count: title.votes });
    case 'keyword':
      return title.word;
    case 'rest':
      return text(by.value === 'label' ? 'notes.column.noLabel' : 'notes.column.noWord');
  }
}

const columns = computed<TitledColumn[]>(() => {
  const known = new Map(notes.map((note) => [note.id, note]));
  const found = arrangeInColumns(notes, by.value, {
    votes,
    commonWords: commonWords.value,
    authorDisplay,
  });
  if (found.every(({ title }) => title.type === 'rest')) return [];
  return found.map(({ title, notes: ids }) => ({
    title: titleOf(title),
    notes: ids.flatMap((id) => known.get(id) ?? []),
  }));
});
const sorted = computed(() => columns.value.reduce((sum, column) => sum + column.notes.length, 0));
const leftOut = computed(() => (by.value === 'person' ? notes.length - sorted.value : 0));
const summary = computed(() => {
  const values = { notes: sorted.value, columns: columns.value.length };
  if (values.columns === 0)
    return text('notes.sort.nothing', { by: text(`notes.sort.${by.value}`) });
  return values.columns === 1 ? text('notes.sort.one', values) : text('notes.sort.summary', values);
});

watch(
  columns,
  (found) => {
    emit('preview', found);
  },
  { immediate: true },
);
void loadCommonWords(language).then((words) => {
  commonWords.value = words;
});
</script>

<template>
  <ArrangePanel
    :title="text('notes.sort.title')"
    :can-apply="columns.length > 0"
    @apply="emit('apply')"
    @close="emit('close')"
  >
    <URadioGroup v-model="by" :legend="text('notes.sort.by')" :items="items" />
    <div role="status" class="flex flex-col gap-1 text-small tabular-nums">
      <p>{{ summary }}</p>
      <p v-if="by === 'person' && columns.length > 0">{{ text('notes.sort.personHint') }}</p>
      <p v-if="leftOut > 0">{{ text('notes.sort.leftOut', { count: leftOut }) }}</p>
    </div>
  </ArrangePanel>
</template>
