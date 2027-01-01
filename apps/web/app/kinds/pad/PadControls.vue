<script setup lang="ts">
import type { Operation } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import type { Pad } from '~/notes/pads';
import BarPopover from '~/selection/BarPopover.vue';
import FormatChoice from '~/selection/FormatChoice.vue';

/** What a pad gives away, and to whom. Its colour and size are among those of all kinds. */
const { pad, side, isClosed } = defineProps<{
  pad: Pad;
  side: 'top' | 'bottom';
  /** Whether the person can take nothing right now. */
  isClosed: boolean;
}>();
const emit = defineEmits<{ change: [operations: Operation[]]; take: []; share: [] }>();
const text = useText();

function set(props: Partial<Pad['props']>): void {
  emit('change', [{ op: 'set', object: pad.id, props }]);
}
</script>

<template>
  <BarButton :label="text('notes.pad.take')" :disabled="isClosed" @click="emit('take')">
    <AppIcon name="pad" />
  </BarButton>
  <FormatChoice :chosen="pad.props.format" @choose="set({ format: $event })" />
  <BarPopover v-if="pad.props.assignee === null" :side="side" :label="text('notes.pad.share')">
    <template #button><AppIcon name="padPerson" /></template>
    <UButton
      color="neutral"
      variant="outline"
      :label="text('notes.pad.share')"
      @click="emit('share')"
    />
    <p class="text-small text-ink-soft">{{ text('notes.pad.shareHint') }}</p>
  </BarPopover>
</template>
