<script setup lang="ts">
import { pathOf } from './icon-paths';
import type { IconName } from './icons';

/** Icons within the ready-made controls, from the own family. The settings of the app name them. */
const { name } = defineProps<{ name: IconName }>();
</script>

<template>
  <svg
    viewBox="0 0 20 20"
    class="fill-none stroke-current stroke-[1.6]"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="pathOf(name)" />
  </svg>
</template>
