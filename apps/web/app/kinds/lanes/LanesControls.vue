<script setup lang="ts">
import {
  leastLaneLength,
  leastLaneSize,
  type DocumentView,
  type Id,
  type MeasuredHeight,
  type ObjectOf,
  type Operation,
} from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import BarPopover from '~/selection/BarPopover.vue';
import { touchesProtected } from '../protected';
import ChoiceRow from '~/selection/ChoiceRow.vue';
import {
  insertLane,
  moveLane,
  removeLane,
  resizeLane,
  resizeLanes,
  turnLanes,
} from './lane-operations';
import { namedLanes } from './lane-names';

/** Swimlanes, to order, resize, add and remove them without dragging. */
const { lanes, view, heightOf, mayProtect, side } = defineProps<{
  lanes: ObjectOf<'lanes'>;
  view: DocumentView;
  /** As the canvas shows it. */
  heightOf: MeasuredHeight;
  mayProtect: boolean;
  side: 'top' | 'bottom';
}>();
const emit = defineEmits<{ change: [operations: Operation[]] }>();
const text = useText();
const board = computed(() => ({ view, heightOf }));

const entries = computed(() => {
  const all = namedLanes(lanes);
  return all.map(({ id, size, name }, index) => ({
    id,
    size,
    name: name === '' ? text('lanes.unnamed', { number: index + 1 }) : name,
    maySize: isPossible(resizeLane(lanes, id, size + 1, board.value)),
    mayGoBack: isPossible(moveLane(lanes, id, -1, board.value)),
    mayGoForth: isPossible(moveLane(lanes, id, 1, board.value)),
    mayInsert: isPossible(insertLane(lanes, id, newId(), board.value)),
    mayRemove: isPossible(removeLane(lanes, id, board.value)),
  }));
});
const direction = computed(() => lanes.props.direction);
const directions = computed(() =>
  (['rows', 'columns'] as const).map((value) => ({ value, label: text(`lanes.${value}`) })),
);
const turned = computed(() => turnLanes(lanes, board.value));
const newId = () => crypto.randomUUID();

/** A lane that would carry something protected along stays where it is. */
function isPossible(operations: readonly Operation[]): boolean {
  return operations.length > 0 && (mayProtect || !touchesProtected(operations, view));
}

function change(operations: Operation[]): void {
  if (operations.length > 0) emit('change', operations);
}

/** An empty field is on its way to another number. */
const isSize = (value: string): boolean => Number(value) >= 1;

function resize(id: Id, size: string): void {
  if (isSize(size)) change(resizeLane(lanes, id, Number(size), board.value));
}

function setLength(length: string): void {
  if (isSize(length)) change(resizeLanes(lanes, Number(length), board.value));
}
</script>

<template>
  <BarPopover :side="side" :label="text('lanes.all')">
    <template #button>
      <AppIcon :name="direction" />
    </template>
    <ChoiceRow
      v-if="isPossible(turned)"
      v-slot="{ value }"
      :label="text('lanes.direction')"
      :items="directions"
      :chosen="direction"
      @choose="$event !== direction && change(turned)"
    >
      <AppIcon :name="value" />
    </ChoiceRow>
    <UFormField :label="text('lanes.length')">
      <UInput
        type="number"
        :min="leastLaneLength"
        class="w-28"
        :model-value="lanes.props.length"
        @change="setLength(($event.target as HTMLInputElement).value)"
      />
    </UFormField>
    <ul class="-m-1 flex max-h-[40dvh] flex-col gap-1 overflow-y-auto p-1">
      <li v-for="entry in entries" :key="entry.id">
        <div role="group" :aria-label="entry.name" class="flex items-center gap-1">
          <span class="w-28 truncate text-small"
            ><bdi>{{ entry.name }}</bdi></span
          >
          <UInput
            type="number"
            :min="leastLaneSize"
            class="w-20"
            :model-value="entry.size"
            :disabled="!entry.maySize"
            :aria-label="text('lanes.size')"
            @change="resize(entry.id, ($event.target as HTMLInputElement).value)"
          />
          <BarButton
            :label="text(`table.${direction}.back`)"
            :disabled="!entry.mayGoBack"
            @click="change(moveLane(lanes, entry.id, -1, board))"
          >
            <AppIcon name="arrow" :class="direction === 'rows' ? '-rotate-90' : 'rotate-180'" />
          </BarButton>
          <BarButton
            :label="text(`table.${direction}.forth`)"
            :disabled="!entry.mayGoForth"
            @click="change(moveLane(lanes, entry.id, 1, board))"
          >
            <AppIcon name="arrow" :class="{ 'rotate-90': direction === 'rows' }" />
          </BarButton>
          <BarButton
            :label="text('lanes.insert')"
            :disabled="!entry.mayInsert"
            @click="change(insertLane(lanes, entry.id, newId(), board))"
          >
            <AppIcon name="add" />
          </BarButton>
          <BarButton
            :label="text('lanes.remove')"
            :disabled="!entry.mayRemove"
            @click="change(removeLane(lanes, entry.id, board))"
          >
            <AppIcon name="trash" />
          </BarButton>
        </div>
      </li>
    </ul>
  </BarPopover>
</template>
