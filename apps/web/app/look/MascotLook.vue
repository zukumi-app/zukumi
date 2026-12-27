<script setup lang="ts">
import SignSheet from './SignSheet.vue';
</script>

<!-- Looks at an empty place. Only decoration, so nobody hears of it. -->
<template>
  <svg viewBox="13 40 215 112.5" class="h-22.5 w-43 shrink-0" data-part="mascot" aria-hidden="true">
    <g transform="translate(6 30) scale(2)">
      <g transform="rotate(-4 32 32)">
        <SignSheet />
        <circle cx="19.5" cy="39" r="7.6" class="fill-sign-paper" />
        <circle cx="22.7" cy="40" r="3.9" class="fill-note-ink" />
        <circle cx="42" cy="39" r="7.6" class="fill-sign-paper" />
        <circle cx="45.2" cy="40" r="3.9" class="fill-note-ink" />
      </g>
    </g>
    <path
      d="M206 78H160Q154 78 154 84V144Q154 150 160 150H220Q226 150 226 144V98"
      stroke-width="4"
      stroke-linecap="round"
      stroke-linejoin="round"
      class="fill-none stroke-edge"
    />
  </svg>
</template>
