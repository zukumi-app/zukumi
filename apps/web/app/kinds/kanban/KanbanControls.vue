<script setup lang="ts">
import {
  leastKanbanColumn,
  type Direction,
  type DocumentView,
  type Id,
  type ObjectOf,
  type Operation,
} from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import BarPopover from '~/selection/BarPopover.vue';
import { touchesProtected } from '../protected';
import { columnNames } from './column-names';
import { addCard, insertColumn, moveColumn, removeColumn, resizeColumn } from './kanban-operations';

/** Columns of a kanban board, to order, add and remove them without dragging. */
const { kanban, direction, view, mayProtect, side } = defineProps<{
  kanban: ObjectOf<'kanban'>;
  /** Of the language of the board. */
  direction: Direction;
  view: DocumentView;
  mayProtect: boolean;
  side: 'top' | 'bottom';
}>();
const emit = defineEmits<{
  change: [operations: Operation[]];
  /** A new card, to be written at once. */
  add: [operations: Operation[], card: Id];
}>();
const text = useText();

const columns = computed(() => {
  const all = columnNames(kanban, text);
  return all.map(({ id, name }, index) => ({
    id,
    name,
    width: kanban.props[`columns/${id}`]?.width,
    before: all[index - 1]?.id ?? null,
    isFirst: index === 0,
    isLast: index === all.length - 1,
    /** Its cards would move to another column. */
    isKept: !mayProtect && touchesProtected(removeColumn(kanban, id, view), view),
  }));
});

/** Whether the first column stands on the right. */
const isTurned = computed(() => direction === 'rtl');

function insertOnTheRight(id: Id, before: Id | null): void {
  change(insertColumn(kanban, isTurned.value ? before : id, newId()));
}

function add(): void {
  const [first] = columns.value;
  if (first === undefined) return;
  const card = newId();
  emit('add', [addCard(kanban, first.id, card, { view })], card);
}

function resize(id: Id, width: string): void {
  // An empty field is on its way to another number.
  if (Number(width) >= 1) change(resizeColumn(kanban, id, Number(width)));
}

function change(operation: Operation | null): void {
  if (operation !== null) emit('change', [operation]);
}

const newId = () => crypto.randomUUID();
</script>

<template>
  <BarButton :label="text('kanban.card')" @click="add">
    <AppIcon name="add" />
  </BarButton>
  <BarPopover :side="side" :label="text('kanban.columns')">
    <template #button><AppIcon name="columns" /></template>
    <ul class="-m-1 flex max-h-[40dvh] flex-col gap-1 overflow-y-auto p-1">
      <li v-for="{ id, name, width, before, isFirst, isLast, isKept } in columns" :key="id">
        <div role="group" :aria-label="name" class="flex items-center gap-1">
          <span class="w-28 truncate text-small">{{ name }}</span>
          <UInput
            type="number"
            :min="leastKanbanColumn"
            class="w-20"
            :model-value="width"
            :aria-label="text('table.columns.size')"
            @change="resize(id, ($event.target as HTMLInputElement).value)"
          />
          <BarButton
            :label="text('table.columns.back')"
            :disabled="isTurned ? isLast : isFirst"
            @click="change(moveColumn(kanban, id, isTurned ? 1 : -1))"
          >
            <AppIcon name="arrow" class="rotate-180" />
          </BarButton>
          <BarButton
            :label="text('table.columns.forth')"
            :disabled="isTurned ? isFirst : isLast"
            @click="change(moveColumn(kanban, id, isTurned ? -1 : 1))"
          >
            <AppIcon name="arrow" />
          </BarButton>
          <BarButton :label="text('table.columns.insert')" @click="insertOnTheRight(id, before)">
            <AppIcon name="add" />
          </BarButton>
          <BarButton
            :label="text('table.columns.remove')"
            :disabled="(isFirst && isLast) || isKept"
            @click="emit('change', removeColumn(kanban, id, view))"
          >
            <AppIcon name="trash" />
          </BarButton>
        </div>
      </li>
    </ul>
  </BarPopover>
</template>
