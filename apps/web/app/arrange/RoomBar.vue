<script setup lang="ts">
import type { ChosenRoom, RoomAxis } from './use-room';

/** Direction and distance for making room beside the selection. A negative distance closes a gap. */
const { room } = defineProps<{ room: ChosenRoom }>();
const emit = defineEmits<{
  turn: [axis: RoomAxis];
  widen: [distance: number];
  confirm: [];
  cancel: [];
}>();
const text = useText();
const { locale } = useI18n();
const bar = useTemplateRef<HTMLElement>('bar');

/** Without anything in the way there is no limit, and assistive technology must not hear "infinite". */
const limits = computed(() => ({
  ...(Number.isFinite(room.least) && { min: Math.ceil(room.least) }),
  ...(Number.isFinite(room.most) && { max: Math.floor(room.most) }),
}));

const step = 10;
const largeStep = 100;

const directions = computed(() =>
  (['x', 'y'] as const).map((value) => ({ value, label: text(`room.${value}`) })),
);
const axis = computed({
  get: () => room.axis,
  set: (value) => {
    emit('turn', value);
  },
});

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter') emit('confirm');
  else if (event.shiftKey && event.key === 'ArrowUp') emit('widen', room.distance + largeStep);
  else if (event.shiftKey && event.key === 'ArrowDown') emit('widen', room.distance - largeStep);
  else return;
  event.preventDefault();
  event.stopPropagation();
}

onMounted(() => {
  bar.value?.querySelector<HTMLInputElement>('[role="spinbutton"]')?.focus();
});
</script>

<template>
  <div
    ref="bar"
    role="group"
    :aria-label="text('commands.room')"
    class="floating flex max-w-full flex-col gap-2 px-4 py-3"
    data-area="panel"
    @keydown.esc.stop="emit('cancel')"
  >
    <div class="flex flex-wrap items-end gap-3">
      <URadioGroup
        v-model="axis"
        orientation="horizontal"
        :legend="text('room.direction')"
        :items="directions"
      />
      <UFormField :label="text('room.distance')">
        <UInputNumber
          :locale="locale"
          :model-value="Math.round(room.distance)"
          v-bind="limits"
          :step="step"
          :step-snapping="false"
          size="md"
          class="w-36"
          @update:model-value="typeof $event === 'number' && emit('widen', $event)"
          @keydown.capture="onKeydown"
        />
      </UFormField>
      <div class="flex gap-2">
        <UButton
          color="neutral"
          variant="ghost"
          :label="text('common.cancel')"
          @click="emit('cancel')"
        />
        <UButton
          :label="text('arrange.confirm')"
          :disabled="room.distance === 0"
          @click="emit('confirm')"
        />
      </div>
    </div>
    <p v-if="room.least === 0 && room.most === 0" role="status" class="max-w-96 text-small">
      {{ text(`room.nothing.${room.axis}`) }}
    </p>
    <p v-if="room.held > 0" class="max-w-96 text-small text-ink-soft">
      {{ text('room.held', { count: room.held }) }}
    </p>
  </div>
</template>
