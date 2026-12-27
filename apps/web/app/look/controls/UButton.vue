<script setup lang="ts">
import { RouterLink } from 'vue-router';

/**
 * Takes the place of the button of the library everywhere in the app. That one brings along all its
 * looks and the code to combine them, which every page would have to load.
 */
const {
  label = undefined,
  color = 'primary',
  variant = 'solid',
  size = 'xl',
  type = 'button',
  to = undefined,
} = defineProps<{
  label?: string;
  color?: 'primary' | 'neutral' | 'error';
  variant?: 'solid' | 'outline' | 'ghost';
  size?: 'md' | 'xl';
  type?: 'button' | 'submit';
  /** Leads to a page instead of doing something. */
  to?: string;
}>();

defineSlots<{
  default?(): unknown;
  /** A symbol before or after the label. */
  leading?(): unknown;
  trailing?(): unknown;
}>();

const still = 'disabled:bg-transparent aria-disabled:bg-transparent';
const looks = {
  primary: {
    solid:
      'bg-primary text-inverted outline-primary/25 hover:bg-primary/75 active:bg-primary/75 disabled:bg-primary aria-disabled:bg-primary',
    outline: `text-primary outline-primary/25 ring ring-inset ring-primary/50 hover:bg-primary/10 focus-visible:ring-primary active:bg-primary/10 ${still}`,
    ghost: `text-primary outline-primary/25 hover:bg-primary/10 active:bg-primary/10 ${still}`,
  },
  neutral: {
    solid:
      'bg-inverted text-inverted outline-inverted/25 hover:bg-inverted/90 active:bg-inverted/90 disabled:bg-inverted aria-disabled:bg-inverted',
    outline:
      'bg-default text-default outline-inverted/25 ring ring-inset ring-accented hover:bg-elevated focus-visible:ring-inverted active:bg-elevated disabled:bg-default aria-disabled:bg-default',
    ghost:
      'text-default outline-inverted/25 hover:bg-elevated active:bg-elevated hover:disabled:bg-transparent hover:aria-disabled:bg-transparent',
  },
  error: {
    solid:
      'bg-error text-inverted outline-error/25 hover:bg-error/90 active:bg-error/90 disabled:bg-error aria-disabled:bg-error',
    outline: `text-error outline-error/25 ring ring-inset ring-error/50 hover:bg-error/10 focus-visible:ring-error active:bg-error/10 ${still}`,
    ghost: `text-error outline-error/25 hover:bg-error/10 active:bg-error/10 ${still}`,
  },
} as const;
const sizes = { md: 'px-2.5 text-sm gap-1.5', xl: 'px-3 text-base gap-2' } as const;
</script>

<template>
  <component
    :is="to === undefined ? 'button' : RouterLink"
    v-bind="to === undefined ? { type } : { to }"
    class="inline-flex items-center justify-center rounded-sm py-2 font-medium transition-colors focus-visible:outline-3 disabled:cursor-not-allowed disabled:opacity-75 aria-disabled:cursor-not-allowed aria-disabled:opacity-75 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
    :class="[looks[color][variant], sizes[size], { 'py-1.5': size === 'md' }]"
  >
    <slot name="leading" />
    <slot>
      <span v-if="label !== undefined" class="truncate">{{ label }}</span>
    </slot>
    <slot name="trailing" />
  </component>
</template>
