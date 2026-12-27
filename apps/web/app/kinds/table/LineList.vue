<script setup lang="ts">
import { plainText, type Id, type ObjectOf, type Operation } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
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

/** All rows or all columns of a table, to order, resize, add and remove them without dragging. */
const { table, line } = defineProps<{ table: ObjectOf<'table'>; line: TableLine }>();
const emit = defineEmits<{ change: [operations: Operation[]] }>();
const text = useText();

const entries = computed(() => {
  const ids = linesOf(table, line);
  return ids.map((id, index) => ({
    id,
    size: sizeOf(table, line, id),
    name: text(`table.${line}.name`, { number: index + 1, text: beginningOf(id) }),
    isFirst: index === 0,
    isLast: index === ids.length - 1,
  }));
});
const icons = { rows: ['up', 'down'], columns: ['before', 'behind'] } as const;

/** What the first cell says, because numbers alone are hard to match with a table. */
function beginningOf(id: Id): string {
  const [other = ''] = linesOf(table, line === 'rows' ? 'columns' : 'rows');
  const cell = line === 'rows' ? `cell/${id}/${other}` : `cell/${other}/${id}`;
  const content = table.texts[cell]?.content;
  return content === undefined ? '' : plainText(content).slice(0, 20);
}

const newId = () => crypto.randomUUID();

function change(operation: Operation | null): void {
  if (operation !== null) emit('change', [operation]);
}

function resize(id: Id, size: string | number): void {
  // An empty field is on its way to another number.
  if (Number(size) >= 1) change(resizeLine(table, line, id, Number(size)));
}
</script>

<template>
  <ul class="-m-1 flex max-h-[40dvh] flex-col gap-1 overflow-y-auto p-1">
    <li v-for="{ id, name, size, isFirst, isLast } in entries" :key="id">
      <div role="group" :aria-label="name" class="flex items-center gap-1">
        <span class="w-28 truncate text-small">{{ name }}</span>
        <UInput
          type="number"
          :min="leastSize(line)"
          class="w-20"
          :model-value="size"
          :aria-label="text(`table.${line}.size`)"
          @change="resize(id, ($event.target as HTMLInputElement).value)"
        />
        <BarButton
          :label="text(`table.${line}.back`)"
          :disabled="isFirst"
          @click="change(moveLine(table, line, id, -1))"
        >
          <AppIcon name="arrow" :class="icons[line][0]" />
        </BarButton>
        <BarButton
          :label="text(`table.${line}.forth`)"
          :disabled="isLast"
          @click="change(moveLine(table, line, id, 1))"
        >
          <AppIcon name="arrow" :class="icons[line][1]" />
        </BarButton>
        <BarButton
          :label="text(`table.${line}.insert`)"
          :disabled="!hasRoomFor(table, line)"
          @click="change(insertLine(table, line, id, newId()))"
        >
          <AppIcon name="add" />
        </BarButton>
        <BarButton
          :label="text(`table.${line}.remove`)"
          :disabled="isFirst && isLast"
          @click="change(removeLine(table, line, id))"
        >
          <AppIcon name="trash" />
        </BarButton>
      </div>
    </li>
  </ul>
</template>

<style scoped>
.up {
  rotate: -90deg;
}

.down {
  rotate: 90deg;
}

.before {
  rotate: 180deg;
}
</style>
