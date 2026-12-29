<script setup lang="ts">
import { captionDirections } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import ChoiceRow from '~/selection/ChoiceRow.vue';
import type { CaptionChange } from '~/selection/properties';
import type { CaptionLook } from './caption-bar';
import { captionIcons } from './route-icons';

/** How everything written on the selected connectors looks. */
const { look } = defineProps<{ look: CaptionLook }>();
const emit = defineEmits<{ change: [change: CaptionChange] }>();
const text = useText();
const panel = useTemplateRef<HTMLElement>('panel');

// The popover may already be open when the choices finish loading.
onMounted(() => {
  const chosen = panel.value?.querySelector<HTMLElement>('[aria-pressed="true"]');
  (chosen ?? panel.value?.querySelector('button'))?.focus();
});

const directions = computed(() =>
  captionDirections.map((value) => ({ value, label: text(`connector.caption.${value}`) })),
);
const sizes = [12, 14, 16, 18, 26, 32, 40, 64].map((value) => ({ value, label: String(value) }));
</script>

<template>
  <div ref="panel" class="flex flex-col gap-3">
    <ChoiceRow
      v-slot="{ value }"
      :label="text('connector.caption.direction')"
      :items="directions"
      :chosen="look.textDirection"
      @choose="emit('change', { textDirection: $event })"
    >
      <AppIcon :name="captionIcons[value]" />
    </ChoiceRow>
    <ChoiceRow
      :label="text('text.size')"
      :items="sizes"
      :chosen="look.fontSize"
      @choose="emit('change', { fontSize: $event })"
    />
  </div>
</template>
