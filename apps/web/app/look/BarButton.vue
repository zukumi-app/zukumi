<script setup lang="ts">
import type { KeyCap } from '~/look/key-cap';
import { vStill } from './still';
import { vTip } from './tip';
import { useTooltipSide } from './tooltip-side';

/**
 * Button of a floating bar. The name appears as a tooltip together with its shortcut, or the reason why
 * it has no effect right now.
 */
const props = withDefaults(
  defineProps<{
    label: string;
    keys?: KeyCap[];
    /** `mixed` if it only counts for a part of what is meant. */
    pressed?: boolean | 'mixed' | undefined;
    /** Has no effect right now, but keeps the focus. */
    disabled?: boolean;
    /** Why it has no effect. */
    reason?: string | undefined;
    /** Needs no tooltip, because everything is there to read or its panel is open. */
    isQuiet?: boolean;
  }>(),
  { keys: () => [], pressed: undefined, reason: undefined },
);

defineOptions({ inheritAttrs: false });
defineSlots<{ default?: () => unknown }>();

const side = useTooltipSide();
const tip = computed(() => {
  if (props.reason !== undefined) return { text: props.reason, side: side?.value };
  return props.isQuiet ? null : { text: props.label, keys: props.keys, side: side?.value };
});
</script>

<template>
  <button
    v-still="disabled"
    v-tip="tip"
    :aria-disabled="disabled || reason !== undefined ? true : undefined"
    :aria-description="reason"
    v-bind="$attrs"
    type="button"
    :aria-label="label"
    :aria-pressed="pressed"
    class="bar-button grid shrink-0 place-items-center rounded-sm px-1.5 hover:bg-hover aria-disabled:text-on-disabled aria-pressed:bg-active aria-pressed:text-on-active aria-[pressed=mixed]:border aria-[pressed=mixed]:border-dashed aria-[pressed=mixed]:border-edge"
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
