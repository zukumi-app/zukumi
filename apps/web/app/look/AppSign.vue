<script setup lang="ts">
import SignSheet from './SignSheet.vue';
</script>

<!-- A sticky note that squints at its folded corner. The text next to it says what it stands for. -->
<template>
  <svg viewBox="0 0 64 64" class="size-8 shrink-0" aria-hidden="true">
    <g transform="rotate(-4 32 32)">
      <SignSheet />
      <circle cx="19.5" cy="39" r="7.6" class="fill-sign-paper" />
      <circle cx="22" cy="36.8" r="3.9" class="fill-note-ink" />
      <circle cx="42" cy="39" r="7.6" class="fill-sign-paper" />
      <circle cx="44.5" cy="36.8" r="3.9" class="fill-note-ink" />
    </g>
  </svg>
</template>
