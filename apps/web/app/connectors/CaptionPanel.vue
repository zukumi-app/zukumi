<script setup lang="ts">
import { kinds } from '@zukumi/model';
import TextSizeChoice from '~/selection/TextSizeChoice.vue';
import type { CaptionChange } from '~/selection/properties';
import LevelOption from '~/settings/LevelOption.vue';
import type { CaptionLook } from './caption-bar';
import DirectionRow from './DirectionRow.vue';

/** How everything written on the selected connectors looks. */
const { look } = defineProps<{ look: CaptionLook }>();
const emit = defineEmits<{ change: [change: CaptionChange] }>();
const panel = useTemplateRef<HTMLElement>('panel');

// The popover may already be open when the choices finish loading.
onMounted(() => {
  const chosen = panel.value?.querySelector<HTMLElement>('[aria-pressed="true"]');
  (chosen ?? panel.value?.querySelector('button'))?.focus();
});

const usual = kinds.connector.defaults();
</script>

<template>
  <div ref="panel" class="flex flex-col gap-1.5">
    <LevelOption option="captionDirection" :is-in-use="look.textDirection !== usual.textDirection">
      <DirectionRow
        :chosen="look.textDirection"
        @choose="emit('change', { textDirection: $event })"
      />
    </LevelOption>
    <TextSizeChoice
      is-panel
      :chosen="look.fontSize"
      @choose="emit('change', { fontSize: $event })"
    />
  </div>
</template>
