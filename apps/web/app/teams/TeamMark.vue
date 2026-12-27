<script setup lang="ts">
import type { Team } from '@zukumi/model';
import { signPaths } from './signs';

/** Colour and sign of a team. Its name stands next to them, so they are hidden from readers. */
const { team } = defineProps<{ team: Pick<Team, 'color' | 'sign'> }>();
</script>

<template>
  <span
    class="mark inline-grid size-6 shrink-0 place-items-center rounded-sm"
    :style="{ backgroundColor: `var(--sr-color-person-${team.color})` }"
    aria-hidden="true"
  >
    <svg
      viewBox="0 0 20 20"
      class="size-4/5 fill-none stroke-current stroke-[1.6]"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path :d="signPaths[team.sign]" />
    </svg>
  </span>
</template>

<style scoped>
/* Here the colour is the content. */
.mark {
  color: var(--sr-color-person-on-person);
  forced-color-adjust: none;
}
</style>
