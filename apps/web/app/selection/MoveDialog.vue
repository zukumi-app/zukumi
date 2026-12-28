<script setup lang="ts">
import DialogFrame from '~/look/DialogFrame.vue';
import type { BoardObject, Id, Point, Rect } from '@zukumi/model';
import { shortTextOr } from '~/announce/describe-change';
import type { Frame } from '~/frames/frame-order';
import { besideOffset, sides, unionOf, type Side } from './move';
import { positionOf, positionOffset } from './position';

/** Moves objects without dragging: into a frame, next to another object or to a position. */
const { objects, others, frames, boundsOf } = defineProps<{
  objects: readonly BoardObject[];
  others: readonly BoardObject[];
  /** Those the objects can be put into. */
  frames: readonly Frame[];
  boundsOf: (id: Id) => Rect | null;
}>();
const emit = defineEmits<{
  move: [offset: Point];
  into: [frame: Frame, area: Rect];
  close: [];
}>();
const text = useText();

const moved = unionOf(objects.map(({ id }) => boundsOf(id)).filter((rect) => rect !== null));
const goals = ['frame', 'object', 'position'] as const;
const isPossible = { frame: frames.length > 0, object: others.length > 0, position: true };
const goal = shallowRef<(typeof goals)[number]>(others.length > 0 ? 'object' : 'position');
const frame = shallowRef<Id | undefined>(frames[0]?.id);
const frameItems = computed(() =>
  frames.map((each) => ({ value: each.id, label: shortTextOr(each, text('frames.untitled')) })),
);
const goalItems = computed(() =>
  goals.map((value) => ({
    value,
    label: text(`move.to.${value}`),
    disabled: !isPossible[value],
  })),
);

const target = shallowRef<Id | undefined>(others[0]?.id);
const side = shallowRef<Side>('right');
const targetItems = computed(() =>
  others.map((object) => ({
    value: object.id,
    label: text('move.object', {
      kind: text(`kind.${object.kind}`),
      text: shortTextOr(object, text('board.describe.empty')),
    }),
  })),
);
const sideItems = computed(() => sides.map((value) => ({ value, label: text(`move.${value}`) })));

const position = reactive(moved === null ? { x: 0, y: 0 } : positionOf(moved));

function chosenOffset(area: Rect): Point | null {
  if (goal.value === 'position') return positionOffset(area, position);
  const beside = target.value === undefined ? null : boundsOf(target.value);
  return beside === null ? null : besideOffset(area, beside, side.value);
}

function confirm(): void {
  if (goal.value === 'frame') {
    const chosen = frames.find(({ id }) => id === frame.value);
    if (moved !== null && chosen !== undefined) emit('into', chosen, moved);
    emit('close');
    return;
  }
  const offset = moved === null ? null : chosenOffset(moved);
  if (offset !== null) emit('move', offset);
  emit('close');
}
</script>

<template>
  <DialogFrame :title="text('move.title')" @close="emit('close')">
    <form class="flex flex-col gap-4" @submit.prevent="confirm">
      <URadioGroup
        v-model="goal"
        orientation="horizontal"
        :legend="text('move.goal')"
        :items="goalItems"
      />
      <UFormField v-if="goal === 'frame'" :label="text('kind.frame')">
        <USelect
          v-bind="frame === undefined ? {} : { modelValue: frame }"
          :items="frameItems"
          class="w-full"
          @update:model-value="frame = $event"
        />
      </UFormField>
      <template v-else-if="goal === 'object'">
        <UFormField :label="text('move.target')">
          <USelectMenu
            v-bind="target === undefined ? {} : { modelValue: target }"
            value-key="value"
            :items="targetItems"
            :search-input="{ placeholder: text('move.search') }"
            class="w-full"
            @update:model-value="target = $event"
          />
        </UFormField>
        <UFormField :label="text('move.side')">
          <USelect v-model="side" :items="sideItems" class="w-full" />
        </UFormField>
      </template>
      <div v-else class="flex flex-wrap gap-x-4 gap-y-2">
        <UFormField v-for="axis in ['x', 'y'] as const" :key="axis" :label="text(`move.${axis}`)">
          <UInput v-model.number="position[axis]" type="number" required class="w-32" />
        </UFormField>
      </div>
      <div><UButton type="submit" :label="text('move.confirm')" /></div>
    </form>
  </DialogFrame>
</template>
