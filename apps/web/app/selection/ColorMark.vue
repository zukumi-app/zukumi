<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import { cssColor } from './free-color';
import { contour, standsOut, useScheme } from './standing-out';

/** Shows on a button which colour is chosen. */
const { token, shape = 'area' } = defineProps<{
  /** Name of the colour token or a free colour, `null` for no colour, `undefined` for several. */
  token: string | null | undefined;
  /** What has the colour. */
  shape?: 'area' | 'line' | 'text';
}>();

const color = computed(() => (token === null || token === undefined ? undefined : cssColor(token)));
const scheme = useScheme();
/** An area has an edge already. */
const edge = computed(() =>
  shape === 'area' || typeof token !== 'string' || standsOut(token, scheme.value)
    ? undefined
    : contour,
);
</script>

<template>
  <span v-if="shape === 'text'" class="relative">
    <AppIcon name="text" class="border-b-3 border-transparent" />
    <span class="strip own-color" :style="[{ '--mark': color }, edge]" />
  </span>
  <span
    v-else
    class="mark"
    :class="{
      line: shape === 'line',
      'own-color': shape === 'line' && color,
      none: token === null,
      mixed: token === undefined,
    }"
    :style="[{ '--mark': color }, edge]"
    aria-hidden="true"
  />
</template>

<style scoped>
.mark {
  border: 1px solid var(--zk-color-edge);
  border-radius: var(--zk-rounded-note);
  background-color: var(--mark, transparent);
  block-size: 20px;
  /* Here the colour is the content. */
  forced-color-adjust: none;
  inline-size: 20px;
}

.strip {
  position: absolute;
  background: var(--mark, currentcolor);
  block-size: 3px;
  /* Here the colour is the content. */
  forced-color-adjust: none;
  inset-block-end: 0;
  inset-inline: 0;
}

.mark.line {
  border: 4px solid var(--mark, var(--zk-color-edge));
  background-color: transparent;
}

.mark.mixed {
  border-style: dashed;
}

.mark.none {
  border: 1px solid var(--zk-color-edge);
  background-image: linear-gradient(
    to top right,
    transparent 47%,
    var(--zk-color-danger) 47% 53%,
    transparent 53%
  );
}
</style>
