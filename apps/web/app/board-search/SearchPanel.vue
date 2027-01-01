<script setup lang="ts">
import type { SearchColor, SearchFilter, SearchHit, SearchQuery } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import FilterGroup from './FilterGroup.vue';
import { colorWord } from '~/selection/color-word';
import { colorToken, inOrder, toggled } from './filter-choices';

/** Search field for the open board. The board itself shows what has been found. */
const { query, hits, current, choices, found, replaceable } = defineProps<{
  query: SearchQuery;
  hits: readonly SearchHit[];
  /** Index of the hit in view, -1 without any. */
  current: number;
  /** What the objects on the board can be filtered by. */
  choices: SearchFilter;
  /** Describes the object of the hit in view. */
  found: string;
  /** Hits the person can replace, `null` without the right to change anything. */
  replaceable: ReadonlySet<SearchHit> | null;
}>();
const emit = defineEmits<{
  change: [part: Partial<SearchQuery>];
  step: [by: 1 | -1];
  selectAll: [];
  replace: [replacement: string];
  replaceAll: [replacement: string];
  close: [];
}>();

const text = useText();
const id = useId();
const panel = useTemplateRef<HTMLElement>('panel');
const isFiltering = shallowRef(countOf(query) > 0);
const isReplacing = shallowRef(false);
const replacement = shallowRef('');

const content = computed({
  get: () => query.text,
  set: (value) => {
    emit('change', { text: value });
  },
});
const active = computed(() => countOf(query));
const isAsked = computed(() => query.text.trim() !== '' || active.value > 0);
const offered = computed(() => inOrder(choices));
const open = computed(() => replaceable ?? new Set<SearchHit>());
const isOpen = computed(() => {
  const hit = hits[current];
  return hit !== undefined && open.value.has(hit);
});
/** Without a word to look for whole objects are found, and there is nothing to replace. */
const left = computed(() => (query.text.trim() === '' ? 0 : hits.length - open.value.size));

function countOf({ kinds, colors, labels }: SearchFilter): number {
  return kinds.length + colors.length + labels.length;
}

function focus(): void {
  const field = panel.value?.querySelector('input');
  field?.focus();
  field?.select();
}

function replaceOne(): void {
  if (isOpen.value) emit('replace', replacement.value);
}

function clearFilter(): void {
  emit('change', { kinds: [], colors: [], labels: [] });
}

function onKeydown(event: KeyboardEvent): void {
  if (event.isComposing) return;
  // Pressed once more, the keys that led here open the search of the browser.
  if (event.ctrlKey || event.metaKey) {
    event.stopPropagation();
    return;
  }
  if (event.key === 'ArrowDown') emit('step', 1);
  else if (event.key === 'ArrowUp') emit('step', -1);
  else if (event.key === 'Enter') emit('step', event.shiftKey ? -1 : 1);
  else return;
  event.preventDefault();
}

function colorName(color: SearchColor): string {
  return colorWord(color, text);
}

onMounted(focus);
defineExpose({ focus });
</script>

<template>
  <section
    ref="panel"
    role="search"
    :aria-label="text('boardSearch.title')"
    class="floating flex max-h-full min-h-0 flex-col gap-2 p-3"
    data-area="panel"
    @keydown.esc.stop="emit('close')"
  >
    <h2 class="sr-only">{{ text('boardSearch.title') }}</h2>
    <div class="flex items-center gap-1">
      <UInput
        v-model="content"
        type="search"
        enterkeyhint="search"
        autocomplete="off"
        class="min-w-0 flex-1"
        :aria-label="text('boardSearch.title')"
        :aria-describedby="`${id}-status`"
        :placeholder="text('boardSearch.title')"
        @keydown="onKeydown"
      />
      <BarButton
        :label="text('boardSearch.previous')"
        :disabled="hits.length === 0"
        @click="emit('step', -1)"
      >
        <AppIcon name="chevron" class="rotate-180" />
      </BarButton>
      <BarButton
        :label="text('boardSearch.next')"
        :disabled="hits.length === 0"
        @click="emit('step', 1)"
      >
        <AppIcon name="chevron" />
      </BarButton>
      <BarButton :label="text('common.close')" @click="emit('close')">
        <AppIcon name="close" />
      </BarButton>
    </div>

    <div :id="`${id}-status`" role="status" class="px-1 text-small">
      <template v-if="hits.length > 0">
        <p class="tabular-nums">
          {{ text('boardSearch.count', { current: current + 1, count: hits.length }) }}
        </p>
        <p class="truncate text-ink-soft">{{ found }}</p>
      </template>
      <p v-else-if="isAsked">{{ text('boardSearch.nothing') }}</p>
      <p v-else class="text-ink-soft">{{ text('boardSearch.hint') }}</p>
    </div>

    <div class="flex flex-wrap items-center gap-1">
      <UButton
        color="neutral"
        variant="ghost"
        :aria-expanded="isFiltering"
        :aria-controls="`${id}-filter`"
        :label="
          active === 0
            ? text('boardSearch.filter')
            : text('boardSearch.filtered', { count: active })
        "
        @click="isFiltering = !isFiltering"
      />
      <UButton
        v-if="replaceable !== null"
        color="neutral"
        variant="ghost"
        :aria-expanded="isReplacing"
        :aria-controls="`${id}-replace`"
        :label="text('boardSearch.replace')"
        @click="isReplacing = !isReplacing"
      />
      <UButton
        v-if="hits.length > 0"
        color="neutral"
        variant="ghost"
        :label="text('boardSearch.selectAll')"
        @click="emit('selectAll')"
      />
    </div>

    <div
      v-if="isReplacing && replaceable !== null"
      :id="`${id}-replace`"
      class="flex flex-col gap-2 px-1"
    >
      <UInput
        v-model="replacement"
        autofocus
        autocomplete="off"
        class="w-full"
        :aria-label="text('boardSearch.with')"
        :placeholder="text('boardSearch.with')"
        @keydown.enter.prevent="!$event.isComposing && replaceOne()"
      />
      <div class="flex flex-wrap gap-2">
        <UButton :label="text('boardSearch.replace')" :disabled="!isOpen" @click="replaceOne" />
        <UButton
          color="neutral"
          variant="outline"
          :label="text('boardSearch.replaceAll', { count: open.size })"
          :disabled="open.size === 0"
          @click="emit('replaceAll', replacement)"
        />
      </div>
      <p v-if="left > 0" class="text-small text-ink-soft">
        {{ text('boardSearch.left', { count: left }) }}
      </p>
    </div>

    <div
      v-if="isFiltering"
      :id="`${id}-filter`"
      class="flex min-h-0 flex-col gap-3 overflow-y-auto px-1 pb-1"
    >
      <FilterGroup
        :title="text('boardSearch.kinds')"
        :choices="offered.kinds.map((value) => ({ value, label: text(`kind.${value}`) }))"
        :chosen="query.kinds"
        @toggle="emit('change', { kinds: toggled(query.kinds, $event) })"
      />
      <FilterGroup
        :title="text('boardSearch.colors')"
        :choices="
          offered.colors.map((value) => ({
            value,
            label: colorName(value),
            color: colorToken(value),
          }))
        "
        :chosen="query.colors"
        @toggle="emit('change', { colors: toggled(query.colors, $event) })"
      />
      <FilterGroup
        :title="text('boardSearch.labels')"
        :choices="offered.labels.map((value) => ({ value, label: value }))"
        :chosen="query.labels"
        @toggle="emit('change', { labels: toggled(query.labels, $event) })"
      />
      <UButton
        v-if="active > 0"
        color="neutral"
        variant="outline"
        class="self-start"
        :label="text('boardSearch.clear')"
        @click="clearFilter"
      />
    </div>
  </section>
</template>
