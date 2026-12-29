<script setup lang="ts">
import type { TemplateOffer } from '@zukumi/model/service';
import type { StyleValue } from 'vue';

/** The template in small, drawn from a few paths. */
const { picture } = defineProps<{ picture: TemplateOffer['picture'] }>();

function lookOf({ color, isLine }: TemplateOffer['picture']['layers'][number]): StyleValue {
  const paint = `var(--zk-color-${color})`;
  return isLine ? { fill: 'none', stroke: paint } : { fill: paint };
}
</script>

<template>
  <svg
    :viewBox="`0 0 ${picture.width} ${picture.height}`"
    class="size-full"
    stroke-width="5"
    aria-hidden="true"
  >
    <path
      v-for="(layer, index) in picture.layers"
      :key="index"
      :d="layer.path"
      :style="lookOf(layer)"
    />
  </svg>
</template>
