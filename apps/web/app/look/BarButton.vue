<script setup lang="ts">
import type { KeyCap } from '~/look/key-cap';
import { vTip } from './tip';
import { useTooltipSide } from './tooltip-side';

/** Button of a floating bar. The name appears as a tooltip together with its shortcut. */
withDefaults(
  defineProps<{
    label: string;
    keys?: KeyCap[];
    pressed?: boolean | undefined;
    disabled?: boolean;
  }>(),
  { keys: () => [], pressed: undefined },
);

defineOptions({ inheritAttrs: false });
defineSlots<{ default?: () => unknown }>();

const side = useTooltipSide();
</script>

<template>
  <button
    v-tip="{ text: label, keys, side }"
    v-bind="$attrs"
    type="button"
    :aria-label="label"
    :aria-pressed="pressed"
    :disabled="disabled"
    class="bar-button grid shrink-0 place-items-center rounded-sm px-1.5 hover:bg-hover disabled:text-on-disabled aria-disabled:text-on-disabled aria-pressed:bg-active aria-pressed:text-on-active"
  >
    <slot />
  </button>
</template>

<style scoped>
/* A bar with sizes of its own hands them down. */
.bar-button {
  block-size: var(--bar-control, var(--zk-component-icon-button-size));
  min-inline-size: var(--bar-control, var(--zk-component-icon-button-size));
}

@media (pointer: coarse) {
  .bar-button {
    block-size: max(44px, var(--bar-control, 0px));
    min-inline-size: max(44px, var(--bar-control, 0px));
  }
}
</style>
