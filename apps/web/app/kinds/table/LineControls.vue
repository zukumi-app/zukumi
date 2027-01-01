<script setup lang="ts">
import type { Command } from '@zukumi/engine';
import { plainText, type Direction, type Id, type ObjectOf, type Operation } from '@zukumi/model';
import { cellsOfLine, type CellPlace } from '@zukumi/model/tables';
import { useLaterParts } from '~/loading/use-later-parts';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import BarPopover from '~/selection/BarPopover.vue';
import type { TextStyleChange } from '~/selection/text-style';
import {
  hasRoomFor,
  insertLine,
  leastSize,
  linesOf,
  moveLine,
  removeLine,
  resizeLine,
  sizeOf,
  type TableLine,
} from './table-operations';

/** Everything about the chosen row or column of a table, without dragging. A lock leaves only its cells. */
const { table, direction, line, id, side, takesFocus } = defineProps<{
  table: ObjectOf<'table'>;
  /** Of the language of the board. */
  direction: Direction;
  line: TableLine;
  id: Id;
  side: 'top' | 'bottom';
  /** The button that brought them here is gone. */
  takesFocus: boolean;
}>();
const emit = defineEmits<{
  change: [operations: Operation[]];
  choose: [id: Id | null];
  run: [command: Command];
  style: [cells: readonly CellPlace[], change: TextStyleChange];
}>();
const text = useText();
const controls = useTemplateRef<HTMLElement>('controls');

onMounted(() => {
  if (!takesFocus) return;
  controls.value?.querySelector<HTMLElement>('button:not([aria-disabled="true"])')?.focus();
});

const ids = computed(() => linesOf(table, line));
const index = computed(() => ids.value.indexOf(id));
const before = computed(() => ids.value[index.value - 1] ?? null);
const behind = computed(() => ids.value[index.value + 1] ?? null);
/** Whether the first column stands on the right. The buttons say left and right as people see it. */
const isTurned = computed(() => line === 'columns' && direction === 'rtl');
const upper = computed(() => (isTurned.value ? behind.value : before.value));
const lower = computed(() => (isTurned.value ? before.value : behind.value));
const withTexts = useAreaLoader();
const { rarePart } = useLaterParts();
/** Loads with the tools for text, which nobody needs before a row or a column is chosen. */
const CellStyleControls = rarePart(
  withTexts(['formatting'], () => import('./CellStyleControls.vue')),
);
const cells = computed(() => cellsOfLine(table.props, line, id));
const limit = computed(() =>
  hasRoomFor(table, line) ? undefined : text(`table.${line}.limit`, { count: ids.value.length }),
);

/** What the first cell says, because numbers alone are hard to match with a table. */
const beginning = computed(() => {
  const [other = ''] = linesOf(table, line === 'rows' ? 'columns' : 'rows');
  const cell = line === 'rows' ? `cell/${id}/${other}` : `cell/${other}/${id}`;
  const content = table.texts[cell]?.content;
  return content === undefined ? '' : plainText(content).slice(0, 20);
});

function change(operation: Operation | null): void {
  if (operation !== null) emit('change', [operation]);
}

function insert(after: Id | null): void {
  const added = crypto.randomUUID();
  const operation = insertLine(table, line, after, added);
  if (operation === null) return;
  emit('change', [operation]);
  emit('choose', added);
}

function remove(): void {
  const next = behind.value ?? before.value;
  change(removeLine(table, line, id));
  emit('choose', next);
}

function resize(size: string | number): void {
  // An empty field is on its way to another number.
  if (Number(size) >= 1) change(resizeLine(table, line, id, Number(size)));
}
</script>

<template>
  <div ref="controls" class="flex items-center gap-1">
    <BarButton
      :label="text(`table.${line}.previous`)"
      :disabled="upper === null"
      @click="emit('choose', upper)"
    >
      <AppIcon name="chevronRight" :class="line === 'rows' ? 'up' : 'over'" />
    </BarButton>
    <p class="text-small whitespace-nowrap tabular-nums" role="status">
      {{ text(`table.${line}.place`, { number: index + 1, count: ids.length }) }}
      <span class="sr-only">{{ beginning }}</span>
    </p>
    <BarButton
      :label="text(`table.${line}.next`)"
      :disabled="lower === null"
      @click="emit('choose', lower)"
    >
      <AppIcon name="chevronRight" :class="{ down: line === 'rows' }" />
    </BarButton>
    <BarButton
      v-if="!table.props.locked"
      :label="text(`table.${line}.insertBefore`)"
      :reason="limit"
      @click="insert(isTurned ? id : before)"
    >
      <AppIcon name="insertLine" :class="{ back: line === 'columns' }" />
    </BarButton>
    <BarButton
      v-if="!table.props.locked"
      :label="text(`table.${line}.insert`)"
      :reason="limit"
      @click="insert(isTurned ? before : id)"
    >
      <AppIcon name="insertLine" :class="line === 'rows' ? 'over' : 'forth'" />
    </BarButton>
    <CellStyleControls
      v-if="cells.length > 0"
      :table="table"
      :cells="cells"
      :side="side"
      @change="emit('style', cells, $event)"
    />
    <BarPopover v-if="!table.props.locked" :side="side" :label="text(`table.${line}.sizeAndPlace`)">
      <template #button><AppIcon name="measures" /></template>
      <div class="flex items-center gap-2">
        <UInput
          type="number"
          :min="leastSize(line)"
          class="w-20"
          :model-value="sizeOf(table, line, id)"
          :aria-label="text(`table.${line}.size`)"
          @change="resize(($event.target as HTMLInputElement).value)"
        />
        <UButton
          color="neutral"
          variant="outline"
          :label="text('table.fit')"
          @click="emit('run', { type: 'fit_line' })"
        />
      </div>
      <div class="flex gap-1">
        <BarButton
          :label="text(`table.${line}.back`)"
          :disabled="upper === null"
          @click="change(moveLine(table, line, id, isTurned ? 1 : -1))"
        >
          <AppIcon name="arrow" :class="line === 'rows' ? 'up' : 'over'" />
        </BarButton>
        <BarButton
          :label="text(`table.${line}.forth`)"
          :disabled="lower === null"
          @click="change(moveLine(table, line, id, isTurned ? -1 : 1))"
        >
          <AppIcon name="arrow" :class="{ down: line === 'rows' }" />
        </BarButton>
      </div>
    </BarPopover>
    <BarButton
      v-if="!table.props.locked"
      :label="text(`table.${line}.remove`)"
      :disabled="ids.length === 1"
      @click="remove"
    >
      <AppIcon name="trash" />
    </BarButton>
    <BarButton :label="text('table.whole')" @click="emit('choose', null)">
      <AppIcon name="close" />
    </BarButton>
  </div>
</template>

<style scoped>
.up,
.back {
  rotate: -90deg;
}

.down,
.forth {
  rotate: 90deg;
}

.over {
  rotate: 180deg;
}
</style>
