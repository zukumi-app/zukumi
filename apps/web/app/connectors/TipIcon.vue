<script setup lang="ts">
import type { ConnectorProps } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import ColorMark from '~/selection/ColorMark.vue';

defineProps<{ tip: ConnectorProps['startTip'] | undefined; isStart: boolean }>();
const icons = {
  none: 'lineSolid',
  arrow: 'arrow',
  triangle: 'tipTriangle',
  dot: 'tipDot',
} as const;
</script>

<template>
  <AppIcon
    v-if="tip"
    :name="icons[tip]"
    :class="{
      '-scale-x-100': isStart,
      '[&>path]:fill-current': tip === 'triangle' || tip === 'dot',
    }"
  />
  <ColorMark v-else :token="undefined" />
</template>
