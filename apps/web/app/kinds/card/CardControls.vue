<script setup lang="ts">
import type { DocumentView, Id, ObjectOf, Operation } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import BarPopover from '~/selection/BarPopover.vue';
import { columnNames } from '../kanban/column-names';
import { addCard, cardsIn, columnOf, shiftCard, toColumn } from '../kanban/kanban-operations';
import DueField from './DueField.vue';

/** What a card says besides its text, and its place on a kanban board. */
const { card, view, side } = defineProps<{
  card: ObjectOf<'card'>;
  view: DocumentView;
  side: 'top' | 'bottom';
}>();
const emit = defineEmits<{
  change: [operations: Operation[]];
  /** A new card, to be written at once. */
  add: [operations: Operation[], card: Id];
}>();
const text = useText();

const place = computed(() => columnOf(card, view));
const columns = computed(() => {
  const kanban = place.value?.kanban;
  if (kanban === undefined) return [];
  return columnNames(kanban, text).map(({ id, name }) => ({ value: id, label: name }));
});
const row = computed(() => {
  if (place.value === null) return { isFirst: true, isLast: true };
  const cards = cardsIn(place.value.kanban, place.value.column, view);
  return { isFirst: cards[0]?.id === card.id, isLast: cards.at(-1)?.id === card.id };
});

type CardLook = Partial<Pick<ObjectOf<'card'>['props'], 'due' | 'done'>>;

function set(props: CardLook): void {
  emit('change', [{ op: 'set', object: card.id, props }]);
}

function change(operation: Operation | null): void {
  if (operation !== null) emit('change', [operation]);
}

function addBelow(): void {
  if (place.value === null) return;
  const { kanban, column } = place.value;
  const added = crypto.randomUUID();
  emit('add', [addCard(kanban, column, added, { view, after: card.id })], added);
}

function moveTo(column: Id): void {
  if (place.value !== null) change(toColumn(card.id, place.value.kanban, column, view));
}
</script>

<template>
  <BarButton
    :label="text('card.done')"
    :pressed="card.props.done"
    @click="set({ done: !card.props.done })"
  >
    <AppIcon name="check" />
  </BarButton>
  <BarPopover :side="side" :label="text('card.details')" starts-in-field>
    <template #button><AppIcon name="calendar" /></template>
    <DueField :key="card.id" class="w-72" :due="card.props.due" @change="set({ due: $event })" />
  </BarPopover>
  <template v-if="place">
    <BarButton :label="text('kanban.cardBelow')" @click="addBelow">
      <AppIcon name="add" />
    </BarButton>
    <BarPopover :side="side" :label="text('kanban.move')">
      <template #button><AppIcon name="columns" /></template>
      <UFormField :label="text('kanban.column')">
        <USelect
          class="w-56"
          :items="columns"
          :model-value="place.column"
          @update:model-value="moveTo"
        />
      </UFormField>
      <div class="flex gap-1">
        <BarButton
          :label="text('table.rows.back')"
          :disabled="row.isFirst"
          @click="change(shiftCard(card, -1, view))"
        >
          <AppIcon name="arrow" class="-rotate-90" />
        </BarButton>
        <BarButton
          :label="text('table.rows.forth')"
          :disabled="row.isLast"
          @click="change(shiftCard(card, 1, view))"
        >
          <AppIcon name="arrow" class="rotate-90" />
        </BarButton>
      </div>
    </BarPopover>
  </template>
</template>
