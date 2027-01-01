<script setup lang="ts">
import type { ShapeVariant } from '@zukumi/model';
import ShapeOutline from '~/shapes/ShapeOutline.vue';
import ShapePicker from '~/shapes/ShapePicker.vue';
import BarPopover from './BarPopover.vue';

/** Turns shapes into another one. Text, size and connectors stay. */
withDefaults(
  defineProps<{
    chosen?: ShapeVariant | undefined;
    side: 'top' | 'bottom';
  }>(),
  { chosen: undefined },
);
const emit = defineEmits<{ choose: [variant: ShapeVariant] }>();
const text = useText();
</script>

<template>
  <BarPopover
    :side="side"
    :label="text('shape.change')"
    :description="text(chosen === undefined ? 'connector.mixed' : `variant.${chosen}`)"
  >
    <template #button><ShapeOutline :variant="chosen ?? 'rectangle'" /></template>
    <template #default="{ close }">
      <ShapePicker
        :label="text('shape.change')"
        :chosen="chosen"
        @choose="(variant) => (emit('choose', variant), close())"
      />
    </template>
  </BarPopover>
</template>
