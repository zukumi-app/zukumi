<script setup lang="ts">
import { captionDirections, type ConnectorProps } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import ChoiceRow from '~/selection/ChoiceRow.vue';
import { captionIcons } from './route-icons';

type Direction = ConnectorProps['textDirection'];

/** How text stands to its line. */
const { chosen } = defineProps<{ chosen: Direction | undefined }>();
const emit = defineEmits<{ choose: [direction: Direction] }>();
const text = useText();
const directions = computed(() =>
  captionDirections.map((value) => ({ value, label: text(`connector.caption.${value}`) })),
);
</script>

<template>
  <ChoiceRow
    v-slot="{ value }"
    is-untitled
    :label="text('connector.caption.direction')"
    :items="directions"
    :chosen="chosen"
    @choose="emit('choose', $event)"
  >
    <AppIcon :name="captionIcons[value]" />
  </ChoiceRow>
</template>
