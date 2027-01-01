<script setup lang="ts">
import { cssColor } from '~/selection/free-color';
import type { Picture } from './picture';

/** Objects as small and calm as they are recognisable. */
const { picture } = defineProps<{ picture: Picture }>();

function colorOf(token: string): string {
  return token === 'none' ? 'none' : cssColor(token);
}
</script>

<template>
  <svg :viewBox="picture.viewBox" class="size-full" aria-hidden="true">
    <g v-for="item in picture.items" :key="item.id">
      <g :style="{ fill: colorOf(item.fill), stroke: colorOf(item.stroke) }" stroke-width="3">
        <path v-if="item.line !== null" :d="item.line" />
        <path v-else-if="item.outline !== null" :d="item.outline" />
        <rect v-else v-bind="item.rect" rx="3" />
      </g>
      <rect
        v-if="item.kind === 'note'"
        v-bind="{ ...item.rect, height: 12 }"
        class="fill-note-edge-shade"
      />
      <rect
        v-for="(bar, index) in item.bars"
        :key="index"
        v-bind="bar"
        :rx="bar.height / 2"
        :style="{ fill: colorOf(item.ink) }"
      />
    </g>
  </svg>
</template>
