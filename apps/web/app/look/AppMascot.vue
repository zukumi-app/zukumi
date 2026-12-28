<script setup lang="ts">
import { drawings, type Pose } from './mascot';

const { pose } = defineProps<{ pose: Pose }>();
</script>

<!-- Only decoration, so nobody hears of it. -->
<template>
  <svg
    viewBox="0 0 128 128"
    class="shrink-0"
    data-part="mascot"
    :data-pose="pose"
    aria-hidden="true"
  >
    <component :is="drawings[pose]" />
  </svg>
</template>
