<script setup lang="ts">
import { countTaken, limits, type DocumentView, type Id, type Operation } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import type { Pad } from '~/notes/pads';
import BarPopover from '~/selection/BarPopover.vue';
import FormatChoice from '~/selection/FormatChoice.vue';
import { noteScaleOf, sizeStepOf } from '~/selection/changing-properties';
import SizeChoice from '~/selection/SizeChoice.vue';

/** What a pad gives away, how much of it, and to whom. Its colour is among those of all kinds. */
const { pad, view, own, side, isClosed } = defineProps<{
  pad: Pad;
  view: DocumentView;
  own: Id;
  side: 'top' | 'bottom';
  /** Whether the person can take nothing right now. */
  isClosed: boolean;
}>();
const emit = defineEmits<{ change: [operations: Operation[]]; take: []; share: [] }>();
const text = useText();

const unlimited = 0;
const choices = [1, 2, 3, 5, 10, 20, limits.notesPerPad];
const limitItems = computed(() => [
  { value: unlimited, label: text('notes.pad.unlimited') },
  ...choices.map((count) => ({ value: count, label: text('notes.pad.each', { count }) })),
]);
/** Depends on the pad, which is a new object after every change. */
const left = computed(() => {
  const { limit } = pad.props;
  if (limit === null) return null;
  const objects = [...view.ids()].flatMap((id) => view.get(id) ?? []);
  return Math.max(0, limit - countTaken(objects, pad.id, own));
});

function set(props: Partial<Pad['props']>): void {
  emit('change', [{ op: 'set', object: pad.id, props }]);
}
</script>

<template>
  <BarButton :label="text('notes.pad.take')" :disabled="isClosed" @click="emit('take')">
    <AppIcon name="pad" />
  </BarButton>
  <FormatChoice :chosen="pad.props.format" @choose="set({ format: $event })" />
  <SizeChoice :chosen="sizeStepOf(pad.props.scale)" @choose="set({ scale: noteScaleOf($event) })" />
  <BarPopover :side="side" :label="text('notes.pad.limit')">
    <template #button><AppIcon name="list" /></template>
    <UFormField :label="text('notes.pad.limit')">
      <USelect
        class="w-56"
        :items="limitItems"
        :model-value="pad.props.limit ?? unlimited"
        @update:model-value="set({ limit: $event === unlimited ? null : $event })"
      />
    </UFormField>
    <p v-if="left !== null" role="status" class="text-small">
      {{ text('notes.pad.left', { count: left }) }}
    </p>
    <template v-if="pad.props.assignee === null">
      <UButton
        color="neutral"
        variant="outline"
        :label="text('notes.pad.share')"
        @click="emit('share')"
      />
      <p class="text-small text-ink-soft">{{ text('notes.pad.shareHint') }}</p>
    </template>
  </BarPopover>
</template>
