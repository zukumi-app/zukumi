<script setup lang="ts">
import type { Command, LineName } from '@zukumi/engine';
import type { Direction, Id, ObjectOf, Operation } from '@zukumi/model';
import type { CellPlace } from '@zukumi/model/tables';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import type { TextStyleChange } from '~/selection/text-style';
import { evenSizes, linesOf, type TableLine } from './table-operations';

/** The first row of a table, and the way to its rows and columns without dragging. */
const { table, direction, chosenLine, side } = defineProps<{
  table: ObjectOf<'table'>;
  /** Of the language of the board. */
  direction: Direction;
  chosenLine: LineName | null;
  side: 'top' | 'bottom';
}>();
const emit = defineEmits<{
  change: [operations: Operation[]];
  run: [command: Command];
  style: [cells: readonly CellPlace[], change: TextStyleChange];
}>();
const text = useText();
const LineControls = defineAsyncComponent(() => import('./LineControls.vue'));

const chosen = computed((): { line: TableLine; id: Id } | null => {
  const line = chosenLine?.startsWith('rows/') === true ? 'rows' : 'columns';
  const id = linesOf(table, line).find((each) => `${line}/${each}` === chosenLine);
  return id === undefined ? null : { line, id };
});

/** Only offered while some cells have a size of their own. */
const evened = computed(() => evenSizes(table));

function toggleHeader(): void {
  const props = { header: !table.props.header };
  emit('change', [{ op: 'set', object: table.id, props }]);
}

/** Other buttons take the place of the one that was used, so the focus has to follow. */
const controls = useTemplateRef<HTMLElement>('controls');
const isChosenHere = shallowRef(false);

function choose(line: TableLine, id: Id | null = null): void {
  isChosenHere.value = true;
  emit('run', { type: 'choose_line', line: id === null ? null : `${line}/${id}` });
}

watch(
  () => chosen.value === null,
  (isWhole) => {
    if (isWhole && isChosenHere.value) controls.value?.querySelector('button')?.focus();
    if (isWhole) isChosenHere.value = false;
  },
  { flush: 'post' },
);
</script>

<template>
  <LineControls
    v-if="chosen"
    :id="chosen.id"
    :table="table"
    :direction="direction"
    :line="chosen.line"
    :side="side"
    :takes-focus="isChosenHere"
    @change="emit('change', $event)"
    @choose="choose(chosen.line, $event)"
    @run="emit('run', $event)"
    @style="(cells, change) => emit('style', cells, change)"
  />
  <div v-else ref="controls" class="flex items-center gap-1">
    <BarButton
      v-for="line in ['rows', 'columns'] as const"
      :key="line"
      :label="text(`table.${line}.choose`)"
      @click="choose(line, linesOf(table, line)[0])"
    >
      <AppIcon :name="line" />
    </BarButton>
    <BarButton
      v-if="!table.props.locked"
      :label="text('table.header')"
      :pressed="table.props.header"
      @click="toggleHeader"
    >
      <AppIcon name="tableHeader" />
    </BarButton>
    <BarButton v-if="evened" :label="text('table.evenSizes')" @click="emit('change', [evened])">
      <AppIcon name="text" />
    </BarButton>
  </div>
</template>
