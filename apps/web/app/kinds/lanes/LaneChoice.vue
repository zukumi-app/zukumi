<script setup lang="ts">
import {
  laneOf,
  type BoardObject,
  type DocumentView,
  type Id,
  type MeasuredHeight,
  type ObjectOf,
  type Operation,
} from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarPopover from '~/selection/BarPopover.vue';
import { touchesProtected } from '../protected';
import { toLane } from './lane-operations';
import { namedLanes } from './lane-names';

/** Moves an object to another swimlane without dragging. */
const { object, view, heightOf, mayProtect, side } = defineProps<{
  object: BoardObject;
  view: DocumentView;
  /** As the canvas shows it. */
  heightOf: MeasuredHeight;
  mayProtect: boolean;
  side: 'top' | 'bottom';
}>();
const emit = defineEmits<{ change: [operations: Operation[]] }>();
const text = useText();

/** The swimlanes the object lies in, `null` for most objects. */
const lanes = computed<ObjectOf<'lanes'> | null>(() => {
  const { parent } = object.props;
  const holder = parent === null ? undefined : view.get(parent);
  return holder?.kind === 'lanes' ? holder : null;
});
const current = computed(() =>
  lanes.value === null ? undefined : (laneOf(object, lanes.value, view, heightOf) ?? undefined),
);
const items = computed(() =>
  (lanes.value === null ? [] : namedLanes(lanes.value)).map(({ id, name }, index) => ({
    value: id,
    label: name === '' ? text('lanes.unnamed', { number: index + 1 }) : name,
    disabled: !mayProtect && touchesProtected(movedTo(id), view),
  })),
);

function movedTo(lane: Id): Operation[] {
  return lanes.value === null ? [] : toLane(object.id, lanes.value, lane, { view, heightOf });
}

function move(lane: Id): void {
  const operations = movedTo(lane);
  if (operations.length > 0) emit('change', operations);
}
</script>

<template>
  <BarPopover v-if="lanes" :side="side" :label="text('lanes.move')">
    <template #button><AppIcon name="move" /></template>
    <URadioGroup
      v-bind="current === undefined ? {} : { modelValue: current }"
      :legend="text('lanes.move')"
      :items="items"
      @update:model-value="move"
    />
  </BarPopover>
</template>
