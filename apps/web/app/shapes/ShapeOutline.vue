<script setup lang="ts">
import type { ShapeVariant } from '@zukumi/model';
import { iconOutline } from './outline';

const { variant, isLarge = false } = defineProps<{ variant: ShapeVariant; isLarge?: boolean }>();
</script>

<template>
  <svg
    viewBox="0 0 20 20"
    class="shrink-0 fill-none stroke-current"
    :class="isLarge ? 'size-7 stroke-[1.2]' : 'size-5 stroke-[1.6]'"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="iconOutline(variant)" />
  </svg>
</template>
