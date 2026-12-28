<script setup lang="ts">
import {
  labelsOf,
  limits,
  type DocumentView,
  type Id,
  type ObjectOf,
  type Operation,
} from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import BarPopover from '~/selection/BarPopover.vue';
import { columnNames } from '../kanban/column-names';
import { addCard, cardsIn, columnOf, shiftCard, toColumn } from '../kanban/kanban-operations';
import { addLabel, mostLabels, removeLabel } from './labels';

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

const labels = computed(() => labelsOf(card.props));
const newLabel = shallowRef('');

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

function add(): void {
  change(addLabel(card, newLabel.value, crypto.randomUUID()));
  newLabel.value = '';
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
  <BarPopover :side="side" :label="text('card.details')">
    <template #button><AppIcon name="list" /></template>
    <div class="flex w-72 flex-col gap-3">
      <UFormField :label="text('card.due')">
        <UInput
          type="date"
          class="w-full"
          :model-value="card.props.due ?? ''"
          @change="set({ due: ($event.target as HTMLInputElement).value || null })"
        />
      </UFormField>
      <form class="flex flex-col gap-2" @submit.prevent="add">
        <UFormField :label="text('card.labels')">
          <div class="flex gap-2">
            <UInput
              v-model="newLabel"
              class="min-w-0 flex-1"
              :maxlength="limits.labelCharacters"
              :disabled="labels.length >= mostLabels"
            />
            <UButton
              type="submit"
              color="neutral"
              variant="outline"
              :label="text('card.addLabel')"
              :disabled="labels.length >= mostLabels"
            />
          </div>
        </UFormField>
        <ul v-if="labels.length > 0" class="flex flex-wrap gap-1">
          <li v-for="{ id, value } in labels" :key="id">
            <button
              type="button"
              class="flex min-h-9 items-center gap-1 rounded-full bg-sunken px-3 text-small hover:bg-hover pointer-coarse:min-h-11"
              :aria-label="text('card.removeLabel', { name: value })"
              @click="change(removeLabel(card, id))"
            >
              {{ value }}
              <AppIcon name="close" class="size-3.5" />
            </button>
          </li>
        </ul>
      </form>
    </div>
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
