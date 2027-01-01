<script setup lang="ts">
import type { Engine } from '@zukumi/engine';
import {
  kanbanColumn,
  type Direction,
  type DocumentView,
  type Id,
  type ObjectOf,
  type Operation,
  type Point,
  type Rect,
} from '@zukumi/model';
import type { Size } from '~/selection/bar-place';
import PlusButton from '../PlusButton.vue';
import { kanbanLines } from '../edge-lines';
import { placeCardButtons } from './card-buttons';
import { columnNames } from './column-names';
import { addCard, cardsIn } from './kanban-operations';

/** Adds a card right where it will stand. */
const { kanban, direction, view, engine, bounds, canvas, obstacles, size } = defineProps<{
  kanban: ObjectOf<'kanban'>;
  direction: Direction;
  view: DocumentView;
  engine: Engine;
  bounds: Rect;
  canvas: Size;
  obstacles: readonly Rect[];
  size: number;
}>();
const emit = defineEmits<{ add: [operations: readonly Operation[], object: Id, field: string] }>();
const text = useText();

const buttons = computed(() => {
  const { columns, width } = kanbanLines(kanban, direction);
  const top = engine.bounds(kanban.id)?.y ?? 0;
  const places = columns.map(({ id, start, size: across }) => {
    const last = cardsIn(kanban, id, view).at(-1);
    const card = last === undefined ? null : engine.bounds(last.id);
    // An empty column has a title above, and the button must not touch it.
    const next =
      card === null
        ? (engine.cardsTop(kanban.id) ?? 0) + size
        : card.y + card.height - top + kanbanColumn[kanban.props.density].gap;
    return { id, middle: start + across / 2, next };
  });
  const isFree = (at: Point, reach: number): boolean => engine.isFreeBeside(kanban.id, at, reach);
  const room = { size, canvas, obstacles, isFree };
  return placeCardButtons(places, bounds, bounds.width / width, room);
});
const names = computed(() => new Map(columnNames(kanban, text).map(({ id, name }) => [id, name])));

function add(column: Id): void {
  const card = crypto.randomUUID();
  emit('add', [addCard(kanban, column, card, { view })], card, 'text');
}
</script>

<template>
  <div
    v-for="{ column, x, y } in buttons"
    :key="column"
    class="pointer-events-none absolute"
    :style="{ left: `${x}px`, top: `${y}px` }"
  >
    <PlusButton
      :label="text('kanban.addCard', { column: names.get(column) ?? '' })"
      :size="size"
      @add="add(column)"
    />
  </div>
</template>
